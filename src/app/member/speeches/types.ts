import type { AttachmentKind, MaterialVisibility } from '@/lib/speech-uploads'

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

export type SpeechEvaluationItem = {
  speech_id: string
  evaluator_id: string | null
  strengths: string | null
  improvements: string | null
  next_focus: string | null
  additional_notes: string | null
  outcome: string | null
  evaluated_at: string
  speaker_seen_at: string | null
}

export type SpeechMaterialItem = {
  speech_id: string
  visibility: MaterialVisibility
  script_text: string | null
  external_url: string | null
  external_label: string | null
  updated_at?: string | null
}

export type SpeechAttachmentItem = {
  id: string
  speech_id: string
  kind: AttachmentKind
  file_name: string
  mime_type: string
  size_bytes: number
  created_at: string
}

export type AudienceNoteItem = {
  id: string
  speech_id: string
  note: string
  suggestion: string | null
  is_anonymous: boolean
  author_name: string
  is_mine: boolean
  speaker_seen_at: string | null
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
  applied_purpose: string | null
  applied_objective: string | null
  applied_audience_confirmed: string | null
  status: string
  evaluator_id: string | null
  evaluator_name: string | null
  evaluation_outcome: string | null
  evaluated_at: string | null
  evaluation: SpeechEvaluationItem | null
  private_note: PrivateNoteItem | null
  material: SpeechMaterialItem | null
  attachments: SpeechAttachmentItem[]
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
  applied_purpose: string | null
  applied_objective: string | null
  applied_audience_confirmed: string | null
  evaluation_outcome: string | null
  evaluated_at: string | null
  evaluation: SpeechEvaluationItem | null
  material: SpeechMaterialItem | null
  attachments: SpeechAttachmentItem[]
}

export type ClubSpeechForAudienceItem = {
  id: string
  title: string
  speaker_name: string
  speech_date: string | null
  meeting_id: string | null
  meeting_date: string | null
  meeting_theme: string | null
  pathway: string | null
  chair_intro: string | null
  my_notes: AudienceNoteItem[]
  shared_material: SpeechMaterialItem | null
  shared_attachments: SpeechAttachmentItem[]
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
