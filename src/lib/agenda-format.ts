import { groupAssignments } from '@/lib/assignments'

export type AgendaAssignment = {
  id?: string
  role_name: string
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

  const { pairs, unpaired, others } = groupAssignments(meeting.meeting_assignments ?? [])

  for (const a of others) {
    text += `*${a.role_name}:* ${getAssigneeName(a)}\n`
  }

  if (others.length > 0 && pairs.length > 0) text += `\n`

  for (const { speech, evaluator } of pairs) {
    text += `*${speech.role_name}:* ${getAssigneeName(speech)}\n`
    if (speech.member_id && speech.speech_title) {
      const level = speech.speech_level ? `[${speech.speech_level}] ` : ''
      const length = speech.speech_length ? ` (${speech.speech_length})` : ''
      text += `  _${level}"${speech.speech_title}"${length}_\n`
    }
    if (speech.member_id && speech.chair_intro) {
      text += `  _Aim: ${speech.chair_intro}_\n`
    }
    if (evaluator) {
      text += `  *${evaluator.role_name}:* ${getAssigneeName(evaluator)}\n`
    }
    text += `\n`
  }

  for (const a of unpaired) {
    text += `*${a.role_name}:* ${getAssigneeName(a)}\n`
  }

  return text.trim()
}
