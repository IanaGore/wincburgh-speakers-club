import { describe, expect, it, vi } from 'vitest'
import {
  extractMeetingDate,
  getRoleNumber,
  isSpeechRoleName,
  syncAssignmentToSpeech,
  unlinkSpeechFromAssignment,
} from '../speech-sync'

describe('speech-sync helpers', () => {
  it('detects speech role names, role numbers, and meeting dates', () => {
    expect(isSpeechRoleName('Speech 1')).toBe(true)
    expect(isSpeechRoleName('Speaker 2')).toBe(true)
    expect(isSpeechRoleName('Evaluator 1')).toBe(false)

    expect(getRoleNumber('Evaluator 2')).toBe(2)
    expect(getRoleNumber('Chairperson')).toBeNull()

    expect(extractMeetingDate({ meeting_date: '2026-12-10' })).toBe('2026-12-10')
    expect(extractMeetingDate([{ meeting_date: '2026-12-11' }])).toBe('2026-12-11')
    expect(extractMeetingDate(null)).toBeNull()
  })

  it('creates a canonical speech linked to the paired evaluator', async () => {
    const insertSpy = vi.fn().mockResolvedValue({ error: null })
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === 'meeting_assignments') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                like: vi.fn().mockResolvedValue({
                  data: [{ role_name: 'Evaluator 1', member_id: 'eval-1' }],
                }),
              })),
            })),
          }
        }
        if (table === 'speeches') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: null }),
              })),
            })),
            insert: insertSpy,
          }
        }
        return {}
      }),
    }

    await syncAssignmentToSpeech(supabase, {
      assignmentId: 'assign-1',
      meetingId: 'meet-1',
      roleName: 'Speech 1',
      memberId: 'speaker-1',
      speechTitle: 'Opening Remarks',
      speechLevel: 'f1',
      speechLength: '6 - 8 minutes',
      meetingDate: '2026-12-20',
      todayIso: '2026-12-07',
    })

    expect(insertSpy).toHaveBeenCalledWith({
      member_id: 'speaker-1',
      evaluator_id: 'eval-1',
      meeting_id: 'meet-1',
      meeting_assignment_id: 'assign-1',
      title: 'Opening Remarks',
      pathway: 'F1',
      target_length: '6 - 8 minutes',
      speech_date: '2026-12-20',
      status: 'planned',
    })
  })

  it('preserves speech as unlinked draft when dropping if private notes or custom title exist', async () => {
    const updateEqSpy = vi.fn().mockResolvedValue({ error: null })
    const updateSpy = vi.fn(() => ({ eq: updateEqSpy }))
    const deleteSpy = vi.fn()

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === 'speeches') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: 'sp-1',
                    member_id: 'u1',
                    title: 'Untitled Speech',
                    chair_intro: null,
                    project: null,
                    feedback_notes: null,
                    evaluated_at: null,
                    status: 'planned',
                  },
                }),
              })),
            })),
            update: updateSpy,
            delete: deleteSpy,
          }
        }
        if (table === 'speech_private_notes') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { speech_id: 'sp-1', focus_goal: 'Pause longer', prep_notes: null, reflection_notes: null },
                }),
              })),
            })),
          }
        }
        return {}
      }),
    }

    await unlinkSpeechFromAssignment(supabase, 'assign-1')

    expect(deleteSpy).not.toHaveBeenCalled()
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        meeting_assignment_id: null,
        meeting_id: null,
        status: 'planned',
        evaluator_id: null,
      }),
    )
    expect(updateEqSpy).toHaveBeenCalledWith('id', 'sp-1')
  })

  it('deletes empty untitled placeholder speech when dropping an unused slot', async () => {
    const deleteEqSpy = vi.fn().mockResolvedValue({ error: null })
    const deleteSpy = vi.fn(() => ({ eq: deleteEqSpy }))

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === 'speeches') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: 'sp-empty',
                    member_id: 'u1',
                    title: 'Untitled Speech',
                    chair_intro: null,
                    project: null,
                    feedback_notes: null,
                    evaluated_at: null,
                    status: 'planned',
                  },
                }),
              })),
            })),
            delete: deleteSpy,
          }
        }
        if (table === 'speech_private_notes') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: null }),
              })),
            })),
          }
        }
        return {}
      }),
    }

    await unlinkSpeechFromAssignment(supabase, 'assign-1')

    expect(deleteSpy).toHaveBeenCalled()
    expect(deleteEqSpy).toHaveBeenCalledWith('id', 'sp-empty')
  })
})
