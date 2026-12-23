import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'
import { createServiceClient } from '@/utils/supabase/service'
import {
  isAppliedCode,
  isValidAppliedConfirmation,
  requiresEvaluatorPass,
} from '@/lib/pathways'
import { sendSpeechFeedbackNotification } from '@/lib/email'

export type FeedbackCoreResult = {
  ok?: boolean
  error?: string
  code?: 'auth_required' | 'validation' | 'not_found' | 'forbidden' | 'server_error'
  deduplicated?: boolean
}

export type EvaluationInput = {
  speechId: string
  strengths: string | null
  improvements: string | null
  nextFocus: string | null
  additionalNotes: string | null
  outcome: string
  appliedAudienceConfirmed: string
}

export type AudienceNoteInput = {
  speechId: string
  note: string
  suggestion: string | null
  isAnonymous: boolean
}

const AUDIENCE_NOTE_DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000

function revalidateSpeechPaths(memberId?: string) {
  revalidatePath('/member/speeches')
  revalidatePath('/member/dashboard')
  revalidatePath('/member/profile')
  if (memberId) {
    revalidatePath(`/member/profile/${memberId}`)
  }
}

export async function notifySpeakerSafely(params: {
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

export async function saveEvaluationCore(input: EvaluationInput): Promise<FeedbackCoreResult> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { ok: false, code: 'auth_required', error: 'You must be signed in.' }
  }

  const speechId = input.speechId.trim()
  const strengths = input.strengths?.trim() || null
  const improvements = input.improvements?.trim() || null
  const nextFocus = input.nextFocus?.trim() || null
  const rawNotes = input.additionalNotes?.trim() || null
  const rawOutcome = input.outcome.trim()
  const rawAppliedConfirmed = input.appliedAudienceConfirmed.trim()

  if (!speechId) {
    return { ok: false, code: 'validation', error: 'Missing speech identifier.' }
  }
  if (strengths && strengths.length > 4000) {
    return { ok: false, code: 'validation', error: 'Strengths must be 4,000 characters or fewer.' }
  }
  if (improvements && improvements.length > 4000) {
    return {
      ok: false,
      code: 'validation',
      error: 'Improvements must be 4,000 characters or fewer.',
    }
  }
  if (nextFocus && nextFocus.length > 500) {
    return {
      ok: false,
      code: 'validation',
      error: 'Next-level focus must be 500 characters or fewer.',
    }
  }
  if (rawNotes && rawNotes.length > 4000) {
    return {
      ok: false,
      code: 'validation',
      error: 'Additional notes must be 4,000 characters or fewer.',
    }
  }
  if (rawOutcome && rawOutcome !== 'passed' && rawOutcome !== 'retry') {
    return { ok: false, code: 'validation', error: 'Invalid evaluation outcome.' }
  }
  if (rawAppliedConfirmed && !isValidAppliedConfirmation(rawAppliedConfirmed)) {
    return { ok: false, code: 'validation', error: 'Invalid audience confirmation value.' }
  }
  if (!strengths && !improvements && !nextFocus && !rawNotes) {
    return { ok: false, code: 'validation', error: 'Please enter feedback before saving.' }
  }

  const { data: speech, error: fetchError } = await supabase
    .from('speeches')
    .select('id, member_id, evaluator_id, title, pathway, status')
    .eq('id', speechId)
    .eq('evaluator_id', user.id)
    .single()

  if (fetchError || !speech) {
    return { ok: false, code: 'not_found', error: 'Assigned speech not found.' }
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
    return {
      ok: false,
      code: 'server_error',
      error: 'Failed to save evaluation. Please try again.',
    }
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

export async function addAudienceNoteCore(input: AudienceNoteInput): Promise<FeedbackCoreResult> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { ok: false, code: 'auth_required', error: 'You must be signed in.' }
  }

  const speechId = input.speechId.trim()
  const note = input.note.trim()
  const suggestion = input.suggestion?.trim() || null
  const isAnonymous = Boolean(input.isAnonymous)

  if (!speechId) {
    return { ok: false, code: 'validation', error: 'Missing speech identifier.' }
  }
  if (!note) {
    return {
      ok: false,
      code: 'validation',
      error: 'Please share what worked well before sending.',
    }
  }
  if (note.length > 500) {
    return { ok: false, code: 'validation', error: 'Your note must be 500 characters or fewer.' }
  }
  if (suggestion && suggestion.length > 500) {
    return {
      ok: false,
      code: 'validation',
      error: 'Your suggestion must be 500 characters or fewer.',
    }
  }

  const { data: speech, error: fetchError } = await supabase
    .from('speeches')
    .select('id, member_id, title')
    .eq('id', speechId)
    .single()

  if (fetchError || !speech) {
    return { ok: false, code: 'not_found', error: 'Speech not found.' }
  }
  if (speech.member_id === user.id) {
    return {
      ok: false,
      code: 'forbidden',
      error: 'Use Private Prep & Reflection for notes on your own speech.',
    }
  }

  // Idempotent deduplication within 24h so flaky Wi-Fi / offline retries never double-send
  const cutoffIso = new Date(Date.now() - AUDIENCE_NOTE_DEDUPE_WINDOW_MS).toISOString()
  let dedupeQuery = supabase
    .from('speech_audience_notes')
    .select('id')
    .eq('speech_id', speechId)
    .eq('author_id', user.id)
    .eq('note', note)
    .eq('is_anonymous', isAnonymous)
    .gte('created_at', cutoffIso)

  if (suggestion !== null) {
    dedupeQuery = dedupeQuery.eq('suggestion', suggestion)
  } else {
    dedupeQuery = dedupeQuery.is('suggestion', null)
  }

  const { data: existingNote } = await dedupeQuery.limit(1).maybeSingle()
  if (existingNote) {
    return { ok: true, deduplicated: true }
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
    return { ok: false, code: 'server_error', error: 'Failed to send feedback note.' }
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
