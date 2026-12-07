export function fmtDate(dateStr: string | null | undefined): string {
  if (!dateStr) return 'No date'
  const iso = dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00Z`
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return dateStr
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function fmtShortDate(dateStr: string | null | undefined): string {
  if (!dateStr) return 'No date'
  const iso = dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00Z`
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return dateStr
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export type MeetingOption = {
  id: string
  meeting_date: string
  theme?: string | null
}

export type MemberOption = {
  id: string
  full_name: string
}

export type PrivateNoteItem = {
  speech_id: string
  focus_goal: string | null
  prep_notes: string | null
  reflection_notes: string | null
  updated_at?: string | null
}

export type AudienceNoteItem = {
  id: string
  speech_id: string
  note: string
  is_anonymous: boolean
  author_name: string
  is_mine: boolean
  created_at: string
}

export type SpeechItem = {
  id: string
  title: string
  speech_date: string | null
  meeting_id: string | null
  meeting_assignment_id: string | null
  session_role_name: string | null
  pathway: string | null
  project: string | null
  target_length: string | null
  actual_length: string | null
  chair_intro: string | null
  status: string
  evaluator_id: string | null
  evaluator_name: string | null
  feedback_notes: string | null
  evaluation_strengths: string | null
  evaluation_improvements: string | null
  evaluation_next_focus: string | null
  evaluation_outcome: string | null
  evaluated_at: string | null
  private_note: PrivateNoteItem | null
  audience_notes: AudienceNoteItem[]
}

export type EvaluationSpeechItem = {
  id: string
  title: string
  speaker_name: string
  speech_date: string | null
  pathway: string | null
  target_length: string | null
  chair_intro: string | null
  feedback_notes: string | null
  evaluation_strengths: string | null
  evaluation_improvements: string | null
  evaluation_next_focus: string | null
  evaluation_outcome: string | null
  evaluated_at: string | null
}

export type ClubSpeechForAudienceItem = {
  id: string
  title: string
  speaker_name: string
  speech_date: string | null
  pathway: string | null
  chair_intro: string | null
  audience_notes: AudienceNoteItem[]
}

export type RoleHistoryItem = {
  id: string
  role_name: string
  meeting_date: string | null
  theme: string | null
}

export type ManualProgressItem = {
  pathway_code: string
  completed: boolean
  completed_at: string | null
  speech_title: string | null
}
