'use server'

import { createClient } from '@/utils/supabase/server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import {
  GENERAL_PATHWAY_CODE,
  PATHWAY_DETAILS,
  isAdvancedCode,
  isFoundationCode,
  normalizePathwayCode,
  type PathwayCode,
} from '@/lib/pathways'

export type SpeechActionResult = {
  ok?: boolean
  error?: string
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  )
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10)
}

function parsePathwayInput(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed.toUpperCase() === GENERAL_PATHWAY_CODE) {
    return GENERAL_PATHWAY_CODE
  }
  const code = normalizePathwayCode(trimmed)
  if (code) return code
  return trimmed.slice(0, 100)
}

function revalidateSpeechPaths(memberId?: string, meetingId?: string | null) {
  revalidatePath('/member/speeches')
  revalidatePath('/member/dashboard')
  revalidatePath('/member/profile')
  if (memberId) {
    revalidatePath(`/member/profile/${memberId}`)
  }
  if (meetingId) {
    revalidatePath(`/admin/meetings/${meetingId}`)
    revalidatePath(`/admin/meetings/${meetingId}/summary`)
  }
}

async function syncPathwayProgressFromSpeech(
  supabase: Awaited<ReturnType<typeof createClient>>,
  params: {
    userId: string
    pathwayCode: PathwayCode | null
    speechTitle: string
    speechDate: string | null
    status: string
    previousTitle?: string | null
  },
) {
  const { userId, pathwayCode, speechTitle, speechDate, status, previousTitle } = params
  if (!pathwayCode) return
  if (speechDate && speechDate > getTodayIsoDate()) return

  const { data: existing } = await supabase
    .from('speech_pathway_progress')
    .select('completed, speech_title')
    .eq('member_id', userId)
    .eq('pathway_code', pathwayCode)
    .maybeSingle()

  const normalizedPrev = previousTitle?.trim() || null
  const existingTitle = existing?.speech_title?.trim() || null
  const shouldSyncTitle = Boolean(
    !existingTitle || (normalizedPrev && existingTitle === normalizedPrev),
  )

  if (isFoundationCode(pathwayCode)) {
    if (status !== 'delivered' && status !== 'passed') return

    if (!existing || !existing.completed) {
      await supabase.from('speech_pathway_progress').upsert(
        {
          member_id: userId,
          pathway_code: pathwayCode,
          completed: true,
          completed_at: speechDate,
          speech_title: speechTitle,
        },
        { onConflict: 'member_id,pathway_code' },
      )
      return
    }

    if (shouldSyncTitle) {
      await supabase
        .from('speech_pathway_progress')
        .update({
          speech_title: speechTitle,
          completed_at: speechDate,
        })
        .eq('member_id', userId)
        .eq('pathway_code', pathwayCode)
    }
    return
  }

  if (isAdvancedCode(pathwayCode) && existing?.completed && shouldSyncTitle) {
    await supabase
      .from('speech_pathway_progress')
      .update({
        speech_title: speechTitle,
        completed_at: speechDate,
      })
      .eq('member_id', userId)
      .eq('pathway_code', pathwayCode)
  }
}

export async function logSpeech(formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) throw new Error('Not logged in')

  const title = String(formData.get('title') ?? '').trim()
  const speechDate = String(formData.get('speech_date') ?? '').trim()
  const meetingId = String(formData.get('meeting_id') ?? '').trim() || null
  const rawPathway = String(formData.get('pathway') ?? '')
  const pathway = parsePathwayInput(rawPathway)
  const project = String(formData.get('project') ?? '').trim() || null
  const targetLength = String(formData.get('target_length') ?? '').trim() || null
  const actualLength = String(formData.get('actual_length') ?? '').trim() || null
  const chairIntro = String(formData.get('chair_intro') ?? '').trim() || null
  const evaluatorId = String(formData.get('evaluator_id') ?? '').trim() || null
  const focusGoal = String(formData.get('focus_goal') ?? '').trim() || null
  const prepNotes = String(formData.get('prep_notes') ?? '').trim() || null

  if (
    !title ||
    title.length > 200 ||
    !isValidIsoDate(speechDate) ||
    (project && project.length > 200) ||
    (targetLength && targetLength.length > 50) ||
    (actualLength && actualLength.length > 50) ||
    (chairIntro && chairIntro.length > 500) ||
    (focusGoal && focusGoal.length > 200) ||
    (prepNotes && prepNotes.length > 4000) ||
    evaluatorId === user.id
  ) {
    redirect('/member/speeches?error=1')
  }

  const todayIso = getTodayIsoDate()
  const status = speechDate > todayIso ? 'planned' : 'delivered'

  const { data: inserted, error } = await supabase
    .from('speeches')
    .insert({
      member_id: user.id,
      title,
      speech_date: speechDate,
      meeting_id: meetingId,
      pathway,
      project,
      target_length: targetLength,
      actual_length: actualLength,
      chair_intro: chairIntro,
      evaluator_id: evaluatorId,
      status,
    })
    .select('id')
    .single()

  if (error || !inserted) {
    redirect('/member/speeches?error=1')
  }

  if (focusGoal || prepNotes) {
    await supabase.from('speech_private_notes').upsert(
      {
        speech_id: inserted.id,
        member_id: user.id,
        focus_goal: focusGoal,
        prep_notes: prepNotes,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'speech_id' },
    )
  }

  await syncPathwayProgressFromSpeech(supabase, {
    userId: user.id,
    pathwayCode: normalizePathwayCode(pathway),
    speechTitle: title,
    speechDate,
    status,
  })

  revalidateSpeechPaths(user.id, meetingId)
  redirect(`/member/speeches?logged=${encodeURIComponent(title)}`)
}

export async function updateSpeech(formData: FormData): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: 'You must be signed in to edit a speech.' }

  const speechId = String(formData.get('speech_id') ?? '').trim()
  const title = String(formData.get('title') ?? '').trim()
  const speechDate = String(formData.get('speech_date') ?? '').trim() || null
  const rawMeetingId = String(formData.get('meeting_id') ?? '').trim() || null
  const pathway = parsePathwayInput(String(formData.get('pathway') ?? ''))
  const project = String(formData.get('project') ?? '').trim() || null
  const targetLength = String(formData.get('target_length') ?? '').trim() || null
  const actualLength = String(formData.get('actual_length') ?? '').trim() || null
  const chairIntro = String(formData.get('chair_intro') ?? '').trim() || null
  const evaluatorId = String(formData.get('evaluator_id') ?? '').trim() || null
  const requestedStatus = String(formData.get('status') ?? '').trim()

  if (!speechId) return { error: 'Missing speech identifier.' }
  if (!title) return { error: 'Speech title cannot be empty.' }
  if (title.length > 200) return { error: 'Speech title must be 200 characters or fewer.' }
  if (speechDate && !isValidIsoDate(speechDate)) return { error: 'Please enter a valid speech date.' }
  if (project && project.length > 200) return { error: 'Project notes must be 200 characters or fewer.' }
  if (targetLength && targetLength.length > 50) return { error: 'Target length must be 50 characters or fewer.' }
  if (actualLength && actualLength.length > 50) return { error: 'Actual time must be 50 characters or fewer.' }
  if (chairIntro && chairIntro.length > 500) return { error: 'Chair intro must be 500 characters or fewer.' }
  if (evaluatorId && evaluatorId === user.id) {
    return { error: 'You cannot assign yourself as evaluator.' }
  }

  const { data: existing, error: fetchError } = await supabase
    .from('speeches')
    .select('id, member_id, meeting_id, meeting_assignment_id, title, pathway, speech_date, evaluator_id, feedback_notes, evaluated_at, status, evaluation_outcome')
    .eq('id', speechId)
    .eq('member_id', user.id)
    .single()

  if (fetchError || !existing) {
    return { error: 'Speech not found.' }
  }

  const hasEvaluation = Boolean(existing.evaluated_at || existing.feedback_notes?.trim())
  if (hasEvaluation && evaluatorId !== (existing.evaluator_id ?? null)) {
    return { error: 'Evaluator cannot be changed after feedback has been submitted.' }
  }

  const todayIso = getTodayIsoDate()
  let nextStatus = speechDate && speechDate > todayIso ? 'planned' : 'delivered'
  if (existing.evaluation_outcome === 'passed' || existing.evaluation_outcome === 'retry') {
    nextStatus = existing.evaluation_outcome
  } else if (existing.status === 'passed' && (!speechDate || speechDate <= todayIso)) {
    nextStatus = 'passed'
  } else if (requestedStatus === 'planned' || requestedStatus === 'delivered') {
    nextStatus = requestedStatus
  }

  const updatePayload: Record<string, string | null> = {
    title,
    speech_date: speechDate,
    pathway,
    project,
    target_length: targetLength,
    actual_length: actualLength,
    chair_intro: chairIntro,
    evaluator_id: evaluatorId,
    status: nextStatus,
    updated_at: new Date().toISOString(),
  }

  if (!existing.meeting_assignment_id) {
    updatePayload.meeting_id = rawMeetingId
  }

  const { error: updateError } = await supabase
    .from('speeches')
    .update(updatePayload)
    .eq('id', speechId)
    .eq('member_id', user.id)

  if (updateError) {
    console.error('Update speech error:', updateError)
    return { error: 'Failed to save speech changes. Please try again.' }
  }

  if (existing.meeting_assignment_id) {
    await supabase
      .from('meeting_assignments')
      .update({
        speech_title: title,
        speech_level: normalizePathwayCode(pathway),
        speech_length: targetLength,
      })
      .eq('id', existing.meeting_assignment_id)
      .eq('member_id', user.id)
  }

  await syncPathwayProgressFromSpeech(supabase, {
    userId: user.id,
    pathwayCode: normalizePathwayCode(pathway),
    speechTitle: title,
    speechDate,
    status: nextStatus,
    previousTitle: existing.title,
  })

  revalidateSpeechPaths(user.id, existing.meeting_id ?? rawMeetingId)
  return { ok: true }
}

export async function savePrivateNotes(formData: FormData): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: 'You must be signed in.' }

  const speechId = String(formData.get('speech_id') ?? '').trim()
  const focusGoal = String(formData.get('focus_goal') ?? '').trim() || null
  const prepNotes = String(formData.get('prep_notes') ?? '').trim() || null
  const reflectionNotes = String(formData.get('reflection_notes') ?? '').trim() || null

  if (!speechId) return { error: 'Missing speech identifier.' }
  if (focusGoal && focusGoal.length > 200) {
    return { error: 'Focus goal must be 200 characters or fewer.' }
  }
  if (prepNotes && prepNotes.length > 4000) {
    return { error: 'Prep notes must be 4000 characters or fewer.' }
  }
  if (reflectionNotes && reflectionNotes.length > 4000) {
    return { error: 'Reflection notes must be 4000 characters or fewer.' }
  }

  const { data: owned } = await supabase
    .from('speeches')
    .select('id')
    .eq('id', speechId)
    .eq('member_id', user.id)
    .single()

  if (!owned) {
    return { error: 'Speech not found.' }
  }

  const { error } = await supabase.from('speech_private_notes').upsert(
    {
      speech_id: speechId,
      member_id: user.id,
      focus_goal: focusGoal,
      prep_notes: prepNotes,
      reflection_notes: reflectionNotes,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'speech_id' },
  )

  if (error) {
    console.error('Save private notes error:', error)
    return { error: 'Failed to save private notes.' }
  }

  revalidatePath('/member/speeches')
  return { ok: true }
}

export async function saveEvaluation(formData: FormData): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: 'You must be signed in.' }

  const speechId = String(formData.get('speech_id') ?? '').trim()
  const strengths = String(formData.get('evaluation_strengths') ?? '').trim() || null
  const improvements = String(formData.get('evaluation_improvements') ?? '').trim() || null
  const nextFocus = String(formData.get('evaluation_next_focus') ?? '').trim() || null
  const rawNotes = String(formData.get('feedback_notes') ?? '').trim() || null
  const rawOutcome = String(formData.get('evaluation_outcome') ?? '').trim()

  if (!speechId) return { error: 'Missing speech identifier.' }
  if (strengths && strengths.length > 4000) {
    return { error: 'Strengths must be 4000 characters or fewer.' }
  }
  if (improvements && improvements.length > 4000) {
    return { error: 'Improvements must be 4000 characters or fewer.' }
  }
  if (nextFocus && nextFocus.length > 500) {
    return { error: 'Next-level focus must be 500 characters or fewer.' }
  }
  if (rawNotes && rawNotes.length > 4000) {
    return { error: 'Additional notes must be 4000 characters or fewer.' }
  }
  if (rawOutcome && rawOutcome !== 'passed' && rawOutcome !== 'retry') {
    return { error: 'Invalid evaluation outcome.' }
  }
  if (!strengths && !improvements && !nextFocus && !rawNotes) {
    return { error: 'Please enter feedback before saving.' }
  }

  const { data: speech, error: fetchError } = await supabase
    .from('speeches')
    .select('id, member_id, evaluator_id, status')
    .eq('id', speechId)
    .eq('evaluator_id', user.id)
    .single()

  if (fetchError || !speech) {
    return { error: 'Assigned speech not found.' }
  }

  const summaryNotes =
    rawNotes ||
    [
      strengths ? `Strengths (Continue): ${strengths}` : null,
      improvements ? `Improvements (Change): ${improvements}` : null,
      nextFocus ? `Next Focus: ${nextFocus}` : null,
    ]
      .filter(Boolean)
      .join('\n\n')

  const outcome = rawOutcome === 'passed' || rawOutcome === 'retry' ? rawOutcome : null
  let nextStatus = speech.status === 'planned' ? 'delivered' : speech.status
  if (outcome === 'passed') nextStatus = 'passed'
  else if (outcome === 'retry') nextStatus = 'retry'
  else if (speech.status === 'passed' || speech.status === 'retry') nextStatus = 'delivered'

  const nowIso = new Date().toISOString()

  const { error } = await supabase
    .from('speeches')
    .update({
      evaluation_strengths: strengths,
      evaluation_improvements: improvements,
      evaluation_next_focus: nextFocus,
      feedback_notes: summaryNotes,
      evaluation_outcome: outcome,
      status: nextStatus,
      evaluated_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', speechId)
    .eq('evaluator_id', user.id)

  if (error) {
    console.error('Save evaluation error:', error)
    return { error: 'Failed to save evaluation. Please try again.' }
  }

  revalidateSpeechPaths(speech.member_id)
  return { ok: true }
}

export async function addFeedback(formData: FormData) {
  const res = await saveEvaluation(formData)
  if (res.error) {
    throw new Error(res.error)
  }
}

export async function addAudienceNote(formData: FormData): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: 'You must be signed in.' }

  const speechId = String(formData.get('speech_id') ?? '').trim()
  const note = String(formData.get('note') ?? '').trim()
  const isAnonymousRaw = formData.get('is_anonymous')
  const isAnonymous = isAnonymousRaw === 'on' || isAnonymousRaw === 'true'

  if (!speechId) return { error: 'Missing speech identifier.' }
  if (!note) return { error: 'Please write a short note before submitting.' }
  if (note.length > 500) return { error: 'Audience notes must be 500 characters or fewer.' }

  const { data: speech, error: fetchError } = await supabase
    .from('speeches')
    .select('id, member_id')
    .eq('id', speechId)
    .single()

  if (fetchError || !speech) {
    return { error: 'Speech not found.' }
  }
  if (speech.member_id === user.id) {
    return { error: 'Use Private Prep & Reflection for notes on your own speech.' }
  }

  const { error } = await supabase.from('speech_audience_notes').insert({
    speech_id: speechId,
    author_id: user.id,
    note,
    is_anonymous: isAnonymous,
  })

  if (error) {
    console.error('Add audience note error:', error)
    return { error: 'Failed to send feedback slip.' }
  }

  revalidateSpeechPaths(speech.member_id)
  return { ok: true }
}

export async function deleteAudienceNote(formData: FormData): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: 'You must be signed in.' }

  const noteId = String(formData.get('note_id') ?? '').trim()
  if (!noteId) return { error: 'Missing note identifier.' }

  const { error } = await supabase
    .from('speech_audience_notes')
    .delete()
    .eq('id', noteId)
    .eq('author_id', user.id)

  if (error) {
    console.error('Delete audience note error:', error)
    return { error: 'Could not delete feedback slip.' }
  }

  revalidatePath('/member/speeches')
  return { ok: true }
}

export async function deleteSpeech(formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not logged in')
  const speechId = String(formData.get('speechId') ?? '').trim()
  await supabase.from('speeches').delete().eq('id', speechId).eq('member_id', user.id)
  revalidateSpeechPaths(user.id)
}

export async function updatePathwayProgress(formData: FormData): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'You must be signed in.' }

  const pathwayCode = normalizePathwayCode(String(formData.get('pathwayCode') ?? ''))
  const speechTitle = String(formData.get('speechTitle') ?? '').trim() || null
  const completedAt = String(formData.get('completedAt') ?? '').trim() || null

  if (!pathwayCode) return { error: 'Invalid ASC pathway code.' }
  if (speechTitle && speechTitle.length > 200) {
    return { error: 'Speech title must be 200 characters or fewer.' }
  }
  if (completedAt && !isValidIsoDate(completedAt)) {
    return { error: 'Please enter a valid completion date.' }
  }

  const { data: existingProgress } = await supabase
    .from('speech_pathway_progress')
    .select('speech_title')
    .eq('member_id', user.id)
    .eq('pathway_code', pathwayCode)
    .maybeSingle()

  const previousTitle = existingProgress?.speech_title?.trim() || null

  const { error } = await supabase.from('speech_pathway_progress').upsert(
    {
      member_id: user.id,
      pathway_code: pathwayCode,
      completed: true,
      completed_at: completedAt,
      speech_title: speechTitle,
    },
    { onConflict: 'member_id,pathway_code' },
  )

  if (error) {
    console.error('Update pathway progress error:', error)
    return { error: 'Failed to update pathway progress.' }
  }

  if (speechTitle || completedAt) {
    const { data: matchingSpeeches } = await supabase
      .from('speeches')
      .select('id, title, speech_date, meeting_assignment_id')
      .eq('member_id', user.id)
      .ilike('pathway', pathwayCode)
      .order('speech_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })

    const candidates = matchingSpeeches ?? []
    const target =
      (previousTitle
        ? candidates.find(row => row.title.trim() === previousTitle)
        : undefined) ??
      candidates.find(row => !row.meeting_assignment_id) ??
      candidates[0]

    if (target) {
      await supabase
        .from('speeches')
        .update({
          title: speechTitle || target.title,
          speech_date: target.meeting_assignment_id
            ? (completedAt ?? target.speech_date)
            : completedAt,
          updated_at: new Date().toISOString(),
        })
        .eq('id', target.id)
        .eq('member_id', user.id)

      if (target.meeting_assignment_id && speechTitle) {
        await supabase
          .from('meeting_assignments')
          .update({ speech_title: speechTitle })
          .eq('id', target.meeting_assignment_id)
          .eq('member_id', user.id)
      }
    } else {
      await supabase.from('speeches').insert({
        member_id: user.id,
        title: speechTitle || `${pathwayCode} — ${PATHWAY_DETAILS[pathwayCode].name}`,
        pathway: pathwayCode,
        speech_date: completedAt,
        status: isAdvancedCode(pathwayCode) ? 'passed' : 'delivered',
      })
    }
  }

  revalidateSpeechPaths(user.id)
  return { ok: true }
}

export async function markPathwayComplete(formData: FormData) {
  const res = await updatePathwayProgress(formData)
  if (res.error) throw new Error(res.error)
}

export async function unmarkPathwayComplete(formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not logged in')

  const pathwayCode = normalizePathwayCode(String(formData.get('pathwayCode') ?? ''))
  if (!pathwayCode) throw new Error('Invalid pathway code')

  const { error } = await supabase
    .from('speech_pathway_progress')
    .update({ completed: false, completed_at: null, speech_title: null })
    .eq('member_id', user.id)
    .eq('pathway_code', pathwayCode)

  if (error) throw new Error('Failed to update pathway progress')

  revalidateSpeechPaths(user.id)
}
