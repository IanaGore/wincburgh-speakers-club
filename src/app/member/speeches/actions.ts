'use server'

import crypto from 'node:crypto'
import { createClient } from '@/utils/supabase/server'
import { createServiceClient } from '@/utils/supabase/service'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import {
  GENERAL_PATHWAY_CODE,
  PATHWAY_DETAILS,
  isAppliedCode,
  isFoundationCode,
  isValidAppliedConfirmation,
  isValidAppliedPurpose,
  normalizePathwayCode,
  requiresEvaluatorPass,
  type PathwayCode,
} from '@/lib/pathways'
import {
  isValidVisibility,
  validateAttachmentMeta,
  validateExternalMediaUrl,
  type AttachmentKind,
  type MaterialVisibility,
} from '@/lib/speech-uploads'
import { sendSpeechFeedbackNotification } from '@/lib/email'

export type SpeechActionResult = {
  ok?: boolean
  error?: string
  speechId?: string
}

const BUCKET = 'speech-attachments'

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

async function notifySpeakerSafely(params: {
  speakerId: string
  speechId: string
  speechTitle: string
  feedbackType: 'evaluation' | 'audience_note'
  authorLabel: string
}) {
  try {
    const admin = createServiceClient()
    const { data: speakerProfile } = await admin
      .from('profiles')
      .select('full_name, contact_email, notify_speech_feedback')
      .eq('id', params.speakerId)
      .maybeSingle()

    if (!speakerProfile || speakerProfile.notify_speech_feedback === false) {
      return
    }

    let recipientEmail = speakerProfile.contact_email?.trim() || ''
    if (!recipientEmail) {
      const { data: authUser } = await admin.auth.admin.getUserById(params.speakerId)
      recipientEmail = authUser.user?.email?.trim() || ''
    }

    if (!recipientEmail) return

    await sendSpeechFeedbackNotification({
      to: recipientEmail,
      speakerName: speakerProfile.full_name || 'Member',
      speechTitle: params.speechTitle,
      speechId: params.speechId,
      feedbackType: params.feedbackType,
      authorLabel: params.authorLabel,
    })
  } catch (err) {
    console.error('Feedback notification error (non-blocking):', err)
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
    appliedAudienceConfirmed?: string | null
    previousTitle?: string | null
  },
) {
  const {
    userId,
    pathwayCode,
    speechTitle,
    speechDate,
    status,
    appliedAudienceConfirmed,
    previousTitle,
  } = params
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

  if (isAppliedCode(pathwayCode)) {
    if (
      (status === 'delivered' || status === 'passed') &&
      appliedAudienceConfirmed === 'confirmed'
    ) {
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
    if (existing?.completed && shouldSyncTitle) {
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

  if (requiresEvaluatorPass(pathwayCode) && existing?.completed && shouldSyncTitle) {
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

export async function createSpeech(formData: FormData): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: 'You must be signed in to add a speech.' }

  const title = String(formData.get('title') ?? '').trim()
  const speechDate = String(formData.get('speech_date') ?? '').trim()
  const meetingId = String(formData.get('meeting_id') ?? '').trim() || null
  const pathway = parsePathwayInput(String(formData.get('pathway') ?? ''))
  const project = String(formData.get('project') ?? '').trim() || null
  const targetLength = String(formData.get('target_length') ?? '').trim() || null
  const actualLength = String(formData.get('actual_length') ?? '').trim() || null
  const chairIntro = String(formData.get('chair_intro') ?? '').trim() || null
  const evaluatorId = String(formData.get('evaluator_id') ?? '').trim() || null
  const focusGoal = String(formData.get('focus_goal') ?? '').trim() || null
  const prepNotes = String(formData.get('prep_notes') ?? '').trim() || null

  const appliedCode = isAppliedCode(pathway)
  const rawAppliedPurpose = String(formData.get('applied_purpose') ?? '').trim()
  const appliedPurpose = appliedCode && rawAppliedPurpose ? rawAppliedPurpose : null
  const appliedObjective = appliedCode
    ? String(formData.get('applied_objective') ?? '').trim() || null
    : null
  const rawAppliedConfirmed = String(formData.get('applied_audience_confirmed') ?? '').trim()
  const appliedConfirmed = appliedCode
    ? rawAppliedConfirmed || 'pending'
    : null

  const rawVisibility = String(formData.get('visibility') ?? 'private').trim()
  const visibility: MaterialVisibility = isValidVisibility(rawVisibility)
    ? rawVisibility
    : 'private'
  const scriptText = String(formData.get('script_text') ?? '').trim() || null
  const externalLabel = String(formData.get('external_label') ?? '').trim() || null
  const externalUrlResult = validateExternalMediaUrl(
    String(formData.get('external_url') ?? ''),
  )

  if (!title) return { error: 'Please enter a speech title.' }
  if (title.length > 200) return { error: 'Speech title must be 200 characters or fewer.' }
  if (!isValidIsoDate(speechDate)) return { error: 'Please choose a valid speech date.' }
  if (project && project.length > 200) return { error: 'Notes must be 200 characters or fewer.' }
  if (targetLength && targetLength.length > 50) return { error: 'Target length must be 50 characters or fewer.' }
  if (actualLength && actualLength.length > 50) return { error: 'Actual time must be 50 characters or fewer.' }
  if (chairIntro && chairIntro.length > 500) return { error: 'Chair intro must be 500 characters or fewer.' }
  if (focusGoal && focusGoal.length > 200) return { error: 'Focus goal must be 200 characters or fewer.' }
  if (prepNotes && prepNotes.length > 4000) return { error: 'Prep notes must be 4,000 characters or fewer.' }
  if (evaluatorId && evaluatorId === user.id) return { error: 'You cannot assign yourself as evaluator.' }
  if (appliedPurpose && !isValidAppliedPurpose(appliedPurpose)) {
    return { error: 'Please choose a valid Applied Speaking purpose.' }
  }
  if (appliedObjective && appliedObjective.length > 500) {
    return { error: 'Measurable objective must be 500 characters or fewer.' }
  }
  if (appliedConfirmed && !isValidAppliedConfirmation(appliedConfirmed)) {
    return { error: 'Please choose a valid audience confirmation status.' }
  }
  if (scriptText && scriptText.length > 30000) {
    return { error: 'Pasted script must be 30,000 characters or fewer.' }
  }
  if (externalLabel && externalLabel.length > 120) {
    return { error: 'Link label must be 120 characters or fewer.' }
  }
  if (!externalUrlResult.ok) {
    return { error: externalUrlResult.error }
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
      applied_purpose: appliedPurpose,
      applied_objective: appliedObjective,
      applied_audience_confirmed: appliedConfirmed,
      status,
    })
    .select('id')
    .single()

  if (error || !inserted) {
    console.error('Create speech error:', error)
    return { error: 'Could not save your speech. Please try again.' }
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

  if (scriptText || externalUrlResult.url || visibility !== 'private') {
    await supabase.from('speech_materials').upsert(
      {
        speech_id: inserted.id,
        member_id: user.id,
        visibility,
        script_text: scriptText,
        external_url: externalUrlResult.url,
        external_label: externalLabel,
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
    appliedAudienceConfirmed: appliedConfirmed,
  })

  revalidateSpeechPaths(user.id, meetingId)
  return { ok: true, speechId: inserted.id }
}

export async function logSpeech(formData: FormData) {
  const res = await createSpeech(formData)
  if (res.error) {
    redirect('/member/speeches?tab=speeches&error=1')
  }
  const title = String(formData.get('title') ?? '').trim()
  redirect(`/member/speeches?tab=speeches&logged=${encodeURIComponent(title)}`)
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

  const appliedCode = isAppliedCode(pathway)
  const rawAppliedPurpose = String(formData.get('applied_purpose') ?? '').trim()
  const appliedPurpose = appliedCode && rawAppliedPurpose ? rawAppliedPurpose : null
  const appliedObjective = appliedCode
    ? String(formData.get('applied_objective') ?? '').trim() || null
    : null
  const rawAppliedConfirmed = String(formData.get('applied_audience_confirmed') ?? '').trim()
  const appliedConfirmed = appliedCode
    ? rawAppliedConfirmed || 'pending'
    : null

  if (!speechId) return { error: 'Missing speech identifier.' }
  if (!title) return { error: 'Speech title cannot be empty.' }
  if (title.length > 200) return { error: 'Speech title must be 200 characters or fewer.' }
  if (speechDate && !isValidIsoDate(speechDate)) return { error: 'Please enter a valid speech date.' }
  if (project && project.length > 200) return { error: 'Notes must be 200 characters or fewer.' }
  if (targetLength && targetLength.length > 50) return { error: 'Target length must be 50 characters or fewer.' }
  if (actualLength && actualLength.length > 50) return { error: 'Actual time must be 50 characters or fewer.' }
  if (chairIntro && chairIntro.length > 500) return { error: 'Chair intro must be 500 characters or fewer.' }
  if (evaluatorId && evaluatorId === user.id) {
    return { error: 'You cannot assign yourself as evaluator.' }
  }
  if (appliedPurpose && !isValidAppliedPurpose(appliedPurpose)) {
    return { error: 'Please choose a valid Applied Speaking purpose.' }
  }
  if (appliedObjective && appliedObjective.length > 500) {
    return { error: 'Measurable objective must be 500 characters or fewer.' }
  }
  if (appliedConfirmed && !isValidAppliedConfirmation(appliedConfirmed)) {
    return { error: 'Please choose a valid audience confirmation status.' }
  }

  const { data: existing, error: fetchError } = await supabase
    .from('speeches')
    .select('id, member_id, meeting_id, meeting_assignment_id, title, pathway, speech_date, evaluator_id, evaluated_at, status, evaluation_outcome')
    .eq('id', speechId)
    .eq('member_id', user.id)
    .single()

  if (fetchError || !existing) {
    return { error: 'Speech not found.' }
  }

  const hasEvaluation = Boolean(existing.evaluated_at)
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
    applied_purpose: appliedPurpose,
    applied_objective: appliedObjective,
    applied_audience_confirmed: appliedConfirmed,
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
    appliedAudienceConfirmed: appliedConfirmed,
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
    return { error: 'Prep notes must be 4,000 characters or fewer.' }
  }
  if (reflectionNotes && reflectionNotes.length > 4000) {
    return { error: 'Reflection notes must be 4,000 characters or fewer.' }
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

export async function saveSpeechMaterials(formData: FormData): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: 'You must be signed in.' }

  const speechId = String(formData.get('speech_id') ?? '').trim()
  const rawVisibility = String(formData.get('visibility') ?? 'private').trim()
  const scriptText = String(formData.get('script_text') ?? '').trim() || null
  const externalLabel = String(formData.get('external_label') ?? '').trim() || null
  const externalUrlResult = validateExternalMediaUrl(
    String(formData.get('external_url') ?? ''),
  )

  if (!speechId) return { error: 'Missing speech identifier.' }
  if (!isValidVisibility(rawVisibility)) return { error: 'Invalid sharing setting.' }
  if (scriptText && scriptText.length > 30000) {
    return { error: 'Pasted script must be 30,000 characters or fewer.' }
  }
  if (externalLabel && externalLabel.length > 120) {
    return { error: 'Link label must be 120 characters or fewer.' }
  }
  if (!externalUrlResult.ok) return { error: externalUrlResult.error }

  const { data: owned } = await supabase
    .from('speeches')
    .select('id')
    .eq('id', speechId)
    .eq('member_id', user.id)
    .single()

  if (!owned) return { error: 'Speech not found.' }

  const { error } = await supabase.from('speech_materials').upsert(
    {
      speech_id: speechId,
      member_id: user.id,
      visibility: rawVisibility,
      script_text: scriptText,
      external_url: externalUrlResult.url,
      external_label: externalLabel,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'speech_id' },
  )

  if (error) {
    console.error('Save speech materials error:', error)
    return { error: 'Failed to save speech materials.' }
  }

  revalidatePath('/member/speeches')
  return { ok: true }
}

export async function createAttachmentUploadUrl(input: {
  speechId: string
  kind: AttachmentKind
  fileName: string
  mimeType: string
  sizeBytes: number
}): Promise<{
  ok?: true
  error?: string
  storagePath?: string
  token?: string
  signedUrl?: string
  fileName?: string
  mimeType?: string
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: 'You must be signed in to upload files.' }

  const speechId = input.speechId.trim()
  if (!speechId) return { error: 'Missing speech identifier.' }

  const validated = validateAttachmentMeta(
    input.kind,
    input.fileName,
    input.mimeType,
    input.sizeBytes,
  )
  if (!validated.ok) return { error: validated.error }

  const { data: owned } = await supabase
    .from('speeches')
    .select('id')
    .eq('id', speechId)
    .eq('member_id', user.id)
    .single()

  if (!owned) return { error: 'Speech not found.' }

  const storagePath = `${user.id}/${speechId}/${input.kind}/${crypto.randomUUID()}-${validated.sanitizedFileName}`
  const admin = createServiceClient()
  const { data, error } = await admin.storage
    .from(BUCKET)
    .createSignedUploadUrl(storagePath)

  if (error || !data) {
    console.error('Create signed upload URL error:', error)
    return { error: 'Could not prepare upload. Please try again.' }
  }

  return {
    ok: true,
    storagePath,
    token: data.token,
    signedUrl: data.signedUrl,
    fileName: validated.sanitizedFileName,
    mimeType: validated.normalizedMime,
  }
}

export async function confirmAttachmentUpload(input: {
  speechId: string
  kind: AttachmentKind
  storagePath: string
  fileName: string
  mimeType: string
  sizeBytes: number
}): Promise<{
  ok?: true
  error?: string
  attachment?: {
    id: string
    speech_id: string
    kind: AttachmentKind
    file_name: string
    mime_type: string
    size_bytes: number
    created_at: string
  }
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: 'You must be signed in.' }

  const speechId = input.speechId.trim()
  const expectedPrefix = `${user.id}/${speechId}/${input.kind}/`
  if (!input.storagePath.startsWith(expectedPrefix)) {
    return { error: 'Invalid upload path.' }
  }

  const validated = validateAttachmentMeta(
    input.kind,
    input.fileName,
    input.mimeType,
    input.sizeBytes,
  )
  if (!validated.ok) return { error: validated.error }

  const { data: owned } = await supabase
    .from('speeches')
    .select('id')
    .eq('id', speechId)
    .eq('member_id', user.id)
    .single()

  if (!owned) return { error: 'Speech not found.' }

  // Ensure speech_materials row exists with private default when attaching a speech file
  if (input.kind === 'speech_file') {
    await supabase.from('speech_materials').upsert(
      {
        speech_id: speechId,
        member_id: user.id,
        visibility: 'private',
      },
      { onConflict: 'speech_id', ignoreDuplicates: true },
    )
  }

  const { data: inserted, error } = await supabase
    .from('speech_attachments')
    .insert({
      speech_id: speechId,
      member_id: user.id,
      kind: input.kind,
      storage_path: input.storagePath,
      file_name: validated.sanitizedFileName,
      mime_type: validated.normalizedMime,
      size_bytes: input.sizeBytes,
    })
    .select('id, speech_id, kind, file_name, mime_type, size_bytes, created_at')
    .single()

  if (error || !inserted) {
    console.error('Confirm attachment upload error:', error)
    return { error: 'Could not save uploaded file record.' }
  }

  revalidatePath('/member/speeches')
  return {
    ok: true,
    attachment: {
      ...inserted,
      kind: inserted.kind as AttachmentKind,
    },
  }
}

export async function deleteAttachment(formData: FormData): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { error: 'You must be signed in.' }

  const attachmentId = String(formData.get('attachment_id') ?? '').trim()
  if (!attachmentId) return { error: 'Missing attachment identifier.' }

  const { data: existing, error: fetchError } = await supabase
    .from('speech_attachments')
    .select('id, storage_path, member_id')
    .eq('id', attachmentId)
    .eq('member_id', user.id)
    .single()

  if (fetchError || !existing) {
    return { error: 'File not found.' }
  }

  const { error: deleteError } = await supabase
    .from('speech_attachments')
    .delete()
    .eq('id', attachmentId)
    .eq('member_id', user.id)

  if (deleteError) {
    console.error('Delete attachment DB error:', deleteError)
    return { error: 'Could not delete file.' }
  }

  try {
    const admin = createServiceClient()
    await admin.storage.from(BUCKET).remove([existing.storage_path])
  } catch (err) {
    console.error('Delete attachment storage error (non-blocking):', err)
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
  const rawAppliedConfirmed = String(formData.get('applied_audience_confirmed') ?? '').trim()

  if (!speechId) return { error: 'Missing speech identifier.' }
  if (strengths && strengths.length > 4000) {
    return { error: 'Strengths must be 4,000 characters or fewer.' }
  }
  if (improvements && improvements.length > 4000) {
    return { error: 'Improvements must be 4,000 characters or fewer.' }
  }
  if (nextFocus && nextFocus.length > 500) {
    return { error: 'Next-level focus must be 500 characters or fewer.' }
  }
  if (rawNotes && rawNotes.length > 4000) {
    return { error: 'Additional notes must be 4,000 characters or fewer.' }
  }
  if (rawOutcome && rawOutcome !== 'passed' && rawOutcome !== 'retry') {
    return { error: 'Invalid evaluation outcome.' }
  }
  if (rawAppliedConfirmed && !isValidAppliedConfirmation(rawAppliedConfirmed)) {
    return { error: 'Invalid audience confirmation value.' }
  }
  if (!strengths && !improvements && !nextFocus && !rawNotes) {
    return { error: 'Please enter feedback before saving.' }
  }

  const { data: speech, error: fetchError } = await supabase
    .from('speeches')
    .select('id, member_id, evaluator_id, title, pathway, status')
    .eq('id', speechId)
    .eq('evaluator_id', user.id)
    .single()

  if (fetchError || !speech) {
    return { error: 'Assigned speech not found.' }
  }

  const outcome =
    requiresEvaluatorPass(speech.pathway) &&
    (rawOutcome === 'passed' || rawOutcome === 'retry')
      ? rawOutcome
      : null
  const nowIso = new Date().toISOString()

  const { error } = await supabase.from('speech_evaluations').upsert(
    {
      speech_id: speechId,
      evaluator_id: user.id,
      strengths,
      improvements,
      next_focus: nextFocus,
      additional_notes: rawNotes,
      outcome,
      evaluated_at: nowIso,
      speaker_seen_at: null,
      updated_at: nowIso,
    },
    { onConflict: 'speech_id' },
  )

  if (error) {
    console.error('Save evaluation error:', error)
    return { error: 'Failed to save evaluation. Please try again.' }
  }

  if (isAppliedCode(speech.pathway) && rawAppliedConfirmed) {
    await supabase
      .from('speeches')
      .update({
        applied_audience_confirmed: rawAppliedConfirmed,
        updated_at: nowIso,
      })
      .eq('id', speechId)
      .eq('evaluator_id', user.id)
  }

  const { data: evalProfile } = await supabase
    .from('profiles')
    .select('full_name')
    .eq('id', user.id)
    .maybeSingle()

  await notifySpeakerSafely({
    speakerId: speech.member_id,
    speechId: speech.id,
    speechTitle: speech.title,
    feedbackType: 'evaluation',
    authorLabel: evalProfile?.full_name || 'Your evaluator',
  })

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
  const suggestion = String(formData.get('suggestion') ?? '').trim() || null
  const isAnonymousRaw = formData.get('is_anonymous')
  const isAnonymous = isAnonymousRaw === 'on' || isAnonymousRaw === 'true'

  if (!speechId) return { error: 'Missing speech identifier.' }
  if (!note) return { error: 'Please share what worked well before sending.' }
  if (note.length > 500) return { error: 'Your note must be 500 characters or fewer.' }
  if (suggestion && suggestion.length > 500) {
    return { error: 'Your suggestion must be 500 characters or fewer.' }
  }

  const { data: speech, error: fetchError } = await supabase
    .from('speeches')
    .select('id, member_id, title')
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
    suggestion,
    is_anonymous: isAnonymous,
    speaker_seen_at: null,
  })

  if (error) {
    console.error('Add audience note error:', error)
    return { error: 'Failed to send feedback note.' }
  }

  let authorLabel = 'A club member'
  if (!isAnonymous) {
    const { data: authorProfile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle()
    authorLabel = authorProfile?.full_name || 'A club member'
  }

  await notifySpeakerSafely({
    speakerId: speech.member_id,
    speechId: speech.id,
    speechTitle: speech.title,
    feedbackType: 'audience_note',
    authorLabel,
  })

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
    return { error: 'Could not delete feedback note.' }
  }

  revalidatePath('/member/speeches')
  return { ok: true }
}

export async function markFeedbackSeen(speechId?: string): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'You must be signed in.' }

  const { error } = await supabase.rpc('mark_speech_feedback_seen', {
    p_speech_id: speechId?.trim() || null,
  })

  if (error) {
    console.error('Mark feedback seen error:', error)
    return { error: 'Could not mark feedback as read.' }
  }

  revalidatePath('/member/speeches')
  revalidatePath('/member/dashboard')
  return { ok: true }
}

export async function updateFeedbackNotificationPreference(
  formData: FormData,
): Promise<SpeechActionResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'You must be signed in.' }

  const enabled = formData.get('notify_speech_feedback') === 'true'

  const { error } = await supabase
    .from('profiles')
    .update({ notify_speech_feedback: enabled })
    .eq('id', user.id)

  if (error) {
    console.error('Notification preference update error:', error)
    return { error: 'Could not update email preference.' }
  }

  revalidatePath('/member/speeches')
  revalidatePath('/member/profile')
  return { ok: true }
}

export async function deleteSpeech(formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not logged in')
  const speechId = String(formData.get('speechId') ?? '').trim()

  // Remove any storage objects owned by this user for this speech before cascade delete
  const { data: files } = await supabase
    .from('speech_attachments')
    .select('storage_path')
    .eq('speech_id', speechId)
    .eq('member_id', user.id)

  await supabase.from('speeches').delete().eq('id', speechId).eq('member_id', user.id)

  if (files && files.length > 0) {
    try {
      const admin = createServiceClient()
      await admin.storage.from(BUCKET).remove(files.map(f => f.storage_path))
    } catch (err) {
      console.error('Cleanup speech attachments error:', err)
    }
  }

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
          ...(isAppliedCode(pathwayCode)
            ? { applied_audience_confirmed: 'confirmed' }
            : {}),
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
        status: requiresEvaluatorPass(pathwayCode) ? 'passed' : 'delivered',
        ...(isAppliedCode(pathwayCode)
          ? { applied_audience_confirmed: 'confirmed' }
          : {}),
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
