import { describe, expect, it } from 'vitest'
import { formatMeetingAgendaText } from '../agenda-format'

describe('formatMeetingAgendaText', () => {
  it('outputs roles in exact sort_order with speech details indented beneath speech rows', () => {
    const text = formatMeetingAgendaText({
      meeting_date: '2027-01-12',
      theme: 'New Beginnings',
      meeting_assignments: [
        {
          id: 'ge',
          role_name: 'General Evaluator',
          sort_order: 4,
          member_id: 'u4',
          profiles: { full_name: 'Dana' },
        },
        {
          id: 'e1',
          role_name: 'Evaluator 1',
          sort_order: 2,
          member_id: 'u2',
          profiles: { full_name: 'Ben' },
        },
        {
          id: 's1',
          role_name: 'Speech 1',
          sort_order: 1,
          member_id: 'u1',
          profiles: { full_name: 'Alice' },
          speech_level: 'F1',
          speech_title: 'My First Speech',
          speech_length: '4 - 6 minutes',
          chair_intro: 'Introduce yourself warmly.',
        },
        {
          id: 'tc',
          role_name: 'Topics Chair',
          sort_order: 3,
          member_id: null,
        },
        {
          id: 'chair',
          role_name: 'Chairperson',
          sort_order: 0,
          member_id: 'u3',
          profiles: { full_name: 'Claire' },
        },
      ],
    })

    const lines = text.split('\n')
    const roleOrder = lines.filter((line) => line.startsWith('*') && line.includes(':*'))
    expect(roleOrder).toEqual([
      '*Chairperson:* Claire',
      '*Speech 1:* Alice',
      '*Evaluator 1:* Ben',
      '*Topics Chair:* OPEN',
      '*General Evaluator:* Dana',
    ])

    const speechIdx = lines.indexOf('*Speech 1:* Alice')
    expect(lines[speechIdx + 1]).toBe('  _[F1] "My First Speech" (4 - 6 minutes)_')
    expect(lines[speechIdx + 2]).toBe('  _Aim: Introduce yourself warmly._')
  })
})
