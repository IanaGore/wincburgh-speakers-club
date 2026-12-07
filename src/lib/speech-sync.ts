import { normalizePathwayCode } from '@/lib/pathways'

export function isSpeechRoleName(roleName: string | null | undefined): boolean {
  const trimmed = roleName?.trim() ?? ''
  return trimmed.startsWith('Speech') || trimmed.startsWith('Speaker')
}

export function getRoleNumber(name: string | null | undefined): number | null {
  if (!name) return null
  const match = name.match(/(\d+)$/)
  return match ? Number(match[1]) : null
}

export function extractMeetingDate(meetingsRelation: unknown): string | null {
  if (!meetingsRelation) return null
  if (Array.isArray(meetingsRelation)) {
    const first = meetingsRelation[0] as { meeting_date?: string | null } | undefined
    return first?.meeting_date ?? null
  }
  if (typeof meetingsRelation === 'object') {
    return (meetingsRelation as { meeting_date?: string | null }).meeting_date ?? null
  }
  return null
}

export type SyncAssignmentParams = {
  assignmentId: string
  meetingId: string
  roleName: string
  memberId: string | null
  speechTitle?: string | null
  speechLevel?: string | null
  speechLength?: string | null
  chairIntro?: string | null
  meetingDate?: string | null
  todayIso?: string
}

type SupabaseLike = {
  from: (table: string) => any
}

async function findPairedEvaluatorId(
  supabase: SupabaseLike,
  meetingId: string,
  roleName: string,
  speakerId: string,
): Promise<string | null> {
  const speechNum = getRoleNumber(roleName)
  if (speechNum === null) return null

  const { data: evaluators } = await supabase
    .from('meeting_assignments')
    .select('role_name, member_id')
    .eq('meeting_id', meetingId)
    .like('role_name', 'Evaluator%')

  if (!Array.isArray(evaluators)) return null

  const match = evaluators.find(
    (e: { role_name?: string | null; member_id?: string | null }) =>
      getRoleNumber(e.role_name) === speechNum &&
      e.member_id &&
      e.member_id !== speakerId,
  )

  return match?.member_id ?? null
}

export async function unlinkSpeechFromAssignment(
  supabase: SupabaseLike,
  assignmentId: string,
): Promise<void> {
  const { data: existing } = await supabase
    .from('speeches')
    .select('id, member_id, title, chair_intro, project, feedback_notes, evaluated_at, status')
    .eq('meeting_assignment_id', assignmentId)
    .maybeSingle()

  if (!existing) return

  const { data: privateNote } = await supabase
    .from('speech_private_notes')
    .select('speech_id, focus_goal, prep_notes, reflection_notes')
    .eq('speech_id', existing.id)
    .maybeSingle()

  const hasPrivateNotes = Boolean(
    privateNote &&
      (privateNote.focus_goal?.trim() ||
        privateNote.prep_notes?.trim() ||
        privateNote.reflection_notes?.trim()),
  )
  const hasCustomTitle =
    Boolean(existing.title?.trim()) && existing.title.trim() !== 'Untitled Speech'
  const hasContent = Boolean(
    hasCustomTitle ||
      existing.chair_intro?.trim() ||
      existing.project?.trim() ||
      existing.feedback_notes?.trim() ||
      existing.evaluated_at ||
      hasPrivateNotes,
  )

  if (!hasContent) {
    await supabase.from('speeches').delete().eq('id', existing.id)
    return
  }

  const updates: Record<string, string | null> = {
    meeting_assignment_id: null,
    meeting_id: null,
    status: existing.evaluated_at ? existing.status : 'planned',
    updated_at: new Date().toISOString(),
  }
  if (!existing.evaluated_at && !existing.feedback_notes) {
    updates.evaluator_id = null
  }

  await supabase.from('speeches').update(updates).eq('id', existing.id)
}

export async function syncAssignmentToSpeech(
  supabase: SupabaseLike,
  params: SyncAssignmentParams,
): Promise<void> {
  const {
    assignmentId,
    meetingId,
    roleName,
    memberId,
    speechTitle,
    speechLevel,
    speechLength,
    chairIntro,
    todayIso = new Date().toISOString().slice(0, 10),
  } = params

  if (!memberId || !isSpeechRoleName(roleName)) {
    await unlinkSpeechFromAssignment(supabase, assignmentId)
    return
  }

  let meetingDate = params.meetingDate ?? null
  if (!meetingDate) {
    const { data: meeting } = await supabase
      .from('meetings')
      .select('meeting_date')
      .eq('id', meetingId)
      .maybeSingle()
    meetingDate = meeting?.meeting_date ?? null
  }

  const pairedEvaluatorId = await findPairedEvaluatorId(
    supabase,
    meetingId,
    roleName,
    memberId,
  )

  const { data: existing } = await supabase
    .from('speeches')
    .select('id, member_id, evaluator_id, evaluated_at, feedback_notes, status, title')
    .eq('meeting_assignment_id', assignmentId)
    .maybeSingle()

  const normalizedLevel = normalizePathwayCode(speechLevel)
  const cleanTitle = speechTitle?.trim() || 'Untitled Speech'
  const cleanLength = speechLength?.trim() || null
  const defaultStatus = meetingDate && meetingDate > todayIso ? 'planned' : 'delivered'

  if (existing && existing.member_id !== memberId) {
    await unlinkSpeechFromAssignment(supabase, assignmentId)
  } else if (existing && existing.member_id === memberId) {
    const updates: Record<string, string | null> = {
      title: cleanTitle,
      pathway: normalizedLevel,
      target_length: cleanLength,
      speech_date: meetingDate,
      meeting_id: meetingId,
      updated_at: new Date().toISOString(),
    }
    if (chairIntro !== undefined) {
      updates.chair_intro = chairIntro?.trim() || null
    }
    if (!existing.evaluated_at && !existing.feedback_notes && !existing.evaluator_id && pairedEvaluatorId) {
      updates.evaluator_id = pairedEvaluatorId
    }
    await supabase.from('speeches').update(updates).eq('id', existing.id)
    return
  }

  const insertPayload: Record<string, string | null> = {
    member_id: memberId,
    evaluator_id: pairedEvaluatorId,
    meeting_id: meetingId,
    meeting_assignment_id: assignmentId,
    title: cleanTitle,
    pathway: normalizedLevel,
    target_length: cleanLength,
    speech_date: meetingDate,
    status: defaultStatus,
  }
  if (chairIntro !== undefined) {
    insertPayload.chair_intro = chairIntro?.trim() || null
  }

  await supabase.from('speeches').insert(insertPayload)
}
