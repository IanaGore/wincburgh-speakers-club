export type ConnectionStatus = 'online' | 'offline' | 'slow'

export type PlatformInstallMode =
  | 'standalone'
  | 'android'
  | 'ios'
  | 'in-app'
  | 'unsupported'

export interface OfflineAssignment {
  id: string
  role_name: string
  member_id: string | null
  assignee_name: string | null
  speech_title: string | null
  speech_level: string | null
  speech_length: string | null
  chair_intro?: string | null
}

export interface OfflineMeeting {
  id: string
  meeting_date: string
  theme: string | null
  agenda_notes: string | null
  assignments: OfflineAssignment[]
}

export interface OfflineAttachmentMeta {
  id: string
  kind: string
  file_name: string
  mime_type: string
  size_bytes: number
}

export interface OfflineSharedMaterial {
  script_text: string | null
  external_url: string | null
  external_label: string | null
}

export interface OfflineAudienceNote {
  id: string
  note: string
  suggestion: string | null
  is_anonymous: boolean
  author_name: string
  created_at: string
}

export interface OfflineMySpeech {
  id: string
  title: string
  speech_date: string | null
  pathway: string | null
  target_length: string | null
  status: string
  evaluator_name: string | null
  evaluation_outcome: string | null
  evaluation: {
    strengths: string | null
    improvements: string | null
    next_focus: string | null
    additional_notes: string | null
    outcome: string | null
    evaluated_at: string | null
  } | null
  audience_notes: OfflineAudienceNote[]
}

export interface OfflineEvaluatingSpeech {
  id: string
  title: string
  speech_date: string | null
  pathway: string | null
  target_length: string | null
  speaker_name: string
  chair_intro: string | null
  applied_purpose: string | null
  applied_objective: string | null
  applied_audience_confirmed: string | null
  evaluation: {
    strengths: string | null
    improvements: string | null
    next_focus: string | null
    additional_notes: string | null
    outcome: string | null
    evaluated_at: string | null
  } | null
  shared_material: OfflineSharedMaterial | null
  attachments: OfflineAttachmentMeta[]
}

export interface OfflineClubSpeech {
  id: string
  title: string
  speech_date: string | null
  pathway: string | null
  speaker_name: string
  chair_intro: string | null
  shared_material: OfflineSharedMaterial | null
  attachments: OfflineAttachmentMeta[]
  my_notes: OfflineAudienceNote[]
}

export interface OfflineRoleFile {
  id: string
  file_name: string
  public_url: string
  mime_type: string | null
  size: number | null
}

export interface OfflineRoleResource {
  id: string
  title: string
  body: string
  files: OfflineRoleFile[]
}

export interface OfflineRoleGuide {
  id: string
  name: string
  slug: string
  description: string | null
  resources: OfflineRoleResource[]
}

export interface OfflineAdminMeeting extends OfflineMeeting {
  formattedAgendaText: string
  summary_notes: string | null
  present_count: number
  total_members: number
}

export interface OfflineMeetingPack {
  version: 1
  syncedAt: string
  userId: string
  isAdmin: boolean
  fullName: string | null
  upcomingMeetings: OfflineMeeting[]
  mySpeeches: OfflineMySpeech[]
  evaluatingSpeeches: OfflineEvaluatingSpeech[]
  clubSpeeches: OfflineClubSpeech[]
  roles: OfflineRoleGuide[]
  adminMeetings: OfflineAdminMeeting[] | null
}

export interface AudienceNotePayload {
  note: string
  suggestion: string | null
  is_anonymous: boolean
}

export interface EvaluationPayload {
  evaluation_strengths: string | null
  evaluation_improvements: string | null
  evaluation_next_focus: string | null
  feedback_notes: string | null
  evaluation_outcome: string | null
  applied_audience_confirmed: string | null
}

export type QueuedMutationStatus = 'pending' | 'syncing' | 'failed' | 'auth_required'

export interface QueuedMutation {
  id: string
  userId: string
  kind: 'audience_note' | 'evaluation'
  speechId: string
  speechTitle: string
  speakerName?: string | null
  payload: AudienceNotePayload | EvaluationPayload
  status: QueuedMutationStatus
  attempts: number
  lastError: string | null
  createdAt: string
  updatedAt: string
}
