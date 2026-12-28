import { sortAssignments } from '@/lib/assignments'
import { isSpeechRoleName } from '@/lib/speech-sync'

export type AgendaAssignment = {
  id?: string
  role_name: string
  sort_order?: number | null
  member_id?: string | null
  profiles?: { full_name?: string | null } | { full_name?: string | null }[] | null
  speech_title?: string | null
  speech_level?: string | null
  speech_length?: string | null
  chair_intro?: string | null
}

export type AgendaMeetingInput = {
  meeting_date: string
  theme?: string | null
  agenda_notes?: string | null
  meeting_assignments?: AgendaAssignment[]
}

function getAssigneeName(assignment: AgendaAssignment): string {
  if (!assignment.member_id) return 'OPEN'
  const rel = assignment.profiles
  if (Array.isArray(rel)) {
    return rel[0]?.full_name || 'Member'
  }
  return rel?.full_name || 'Member'
}

export function formatMeetingAgendaText(meeting: AgendaMeetingInput): string {
  const dateStr = new Date(meeting.meeting_date).toLocaleDateString('en-GB', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })

  let text = `🎙️ *Speakers Club Programme*\n📅 *Date:* ${dateStr}\n`
  if (meeting.theme) text += `💡 *Theme:* ${meeting.theme}\n`
  if (meeting.agenda_notes) text += `📝 *Notes:* ${meeting.agenda_notes}\n`
  text += `\n`

  const sorted = sortAssignments(meeting.meeting_assignments ?? [])

  for (const a of sorted) {
    text += `*${a.role_name}:* ${getAssigneeName(a)}\n`
    if (isSpeechRoleName(a.role_name) && a.member_id) {
      if (a.speech_title) {
        const level = a.speech_level ? `[${a.speech_level}] ` : ''
        const length = a.speech_length ? ` (${a.speech_length})` : ''
        text += `  _${level}"${a.speech_title}"${length}_\n`
      }
      if (a.chair_intro) {
        text += `  _Aim: ${a.chair_intro}_\n`
      }
    }
  }

  return text.trim()
}
