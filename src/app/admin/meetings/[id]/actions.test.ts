import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  createServiceClient: vi.fn(),
  revalidatePath: vi.fn(),
  checkAdmin: vi.fn(),
  syncAssignmentToSpeech: vi.fn(),
  unlinkSpeechFromAssignment: vi.fn(),
  sendRoleAssignedNotification: vi.fn(),
}))

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock('@/utils/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/utils/supabase/service', () => ({ createServiceClient: mocks.createServiceClient }))
vi.mock('@/utils/supabase/auth-helpers', () => ({ checkAdmin: mocks.checkAdmin }))
vi.mock('@/lib/email', () => ({
  sendRoleAssignedNotification: mocks.sendRoleAssignedNotification,
}))
vi.mock('@/lib/speech-sync', async () => {
  const actual = await vi.importActual<typeof import('@/lib/speech-sync')>('@/lib/speech-sync')
  return {
    ...actual,
    syncAssignmentToSpeech: mocks.syncAssignmentToSpeech,
    unlinkSpeechFromAssignment: mocks.unlinkSpeechFromAssignment,
  }
})

import {
  addCustomRole,
  confirmRandomAssignments,
  quickAssignMember,
  reorderRoles,
  updateAssignment,
  updateMeetingDetails,
} from './actions'

function makeFormData(entries: Record<string, string>) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(entries)) {
    fd.set(k, v)
  }
  return fd
}

describe('meeting management actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.checkAdmin.mockResolvedValue({ id: 'admin-1' })
  })

  describe('updateMeetingDetails', () => {
    it('rejects impossible calendar dates', async () => {
      mocks.createClient.mockResolvedValueOnce({ from: vi.fn() })

      const res = await updateMeetingDetails(
        makeFormData({
          meeting_id: 'm1',
          meeting_date: '2026-02-31',
          theme: 'Test',
        }),
      )

      expect(res).toEqual({ error: 'Please enter a valid meeting date.' })
    })

    it('rejects duplicate meeting dates on another meeting', async () => {
      const updateSpy = vi.fn()
      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              neq: vi.fn(() => ({
                limit: vi.fn().mockResolvedValue({ data: [{ id: 'm2' }], error: null }),
              })),
            })),
          })),
          update: updateSpy,
        })),
      })

      const res = await updateMeetingDetails(
        makeFormData({
          meeting_id: 'm1',
          meeting_date: '2026-07-07',
          theme: 'Confidence',
        }),
      )

      expect(res).toEqual({ error: 'Another meeting is already scheduled on this date.' })
      expect(updateSpy).not.toHaveBeenCalled()
    })

    it('updates date, theme, and agenda_notes and revalidates paths', async () => {
      const updateNotSpy = vi.fn().mockResolvedValue({ error: null })
      const updateEqSpy = vi.fn().mockResolvedValue({ error: null })
      const updateSpy = vi.fn(() => ({ eq: updateEqSpy }))

      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn((table: string) => {
          if (table === 'speeches') {
            return { update: vi.fn(() => ({ eq: vi.fn(() => ({ not: updateNotSpy })) })) }
          }
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                neq: vi.fn(() => ({
                  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
                })),
              })),
            })),
            update: updateSpy,
          }
        }),
      })

      const res = await updateMeetingDetails(
        makeFormData({
          meeting_id: 'm1',
          meeting_date: '2026-07-07',
          theme: 'Storytelling',
          agenda_notes: 'Arrive at 6:30pm',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(updateSpy).toHaveBeenCalledWith({
        meeting_date: '2026-07-07',
        theme: 'Storytelling',
        agenda_notes: 'Arrive at 6:30pm',
      })
      expect(updateEqSpy).toHaveBeenCalledWith('id', 'm1')
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/admin/meetings/m1')
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/member/dashboard')
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/meetings')
    })

    it('propagates checkAdmin rejection for non-admins', async () => {
      mocks.checkAdmin.mockRejectedValueOnce(new Error('Unauthorized'))

      await expect(
        updateMeetingDetails(
          makeFormData({
            meeting_id: 'm1',
            meeting_date: '2026-07-07',
            theme: 'Test',
          }),
        ),
      ).rejects.toThrow('Unauthorized')
    })
  })

  describe('updateAssignment', () => {
    it('rejects empty role names', async () => {
      mocks.createClient.mockResolvedValueOnce({ from: vi.fn() })

      const res = await updateAssignment(
        makeFormData({
          assignment_id: 'a1',
          meeting_id: 'm1',
          role_name: '   ',
          member_id: '',
        }),
      )

      expect(res).toEqual({ error: 'Role name cannot be empty.' })
    })

    it('rejects duplicate role names within the same meeting', async () => {
      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                neq: vi.fn(() => ({
                  limit: vi.fn().mockResolvedValue({ data: [{ id: 'a2' }], error: null }),
                })),
              })),
            })),
          })),
        })),
      })

      const res = await updateAssignment(
        makeFormData({
          assignment_id: 'a1',
          meeting_id: 'm1',
          role_name: 'Timekeeper',
          member_id: '',
        }),
      )

      expect(res).toEqual({
        error: 'A role named "Timekeeper" already exists in this meeting.',
      })
    })

    it('rejects invalid speech levels', async () => {
      mocks.createClient.mockResolvedValueOnce({ from: vi.fn() })

      const res = await updateAssignment(
        makeFormData({
          assignment_id: 'a1',
          meeting_id: 'm1',
          role_name: 'Speech 1',
          member_id: 'u1',
          speech_level: 'Z9',
        }),
      )

      expect(res).toEqual({ error: 'Invalid speech level.' })
    })

    it('clears speech details when unassigned or renamed to a non-speech role', async () => {
      const updateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const updateFirstEq = vi.fn(() => ({ eq: updateFinalEq }))
      const updateSpy = vi.fn(() => ({ eq: updateFirstEq }))

      mocks.createClient.mockResolvedValue({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                neq: vi.fn(() => ({
                  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
                })),
                maybeSingle: vi.fn().mockResolvedValue({ data: { member_id: 'u1' }, error: null }),
              })),
            })),
          })),
          update: updateSpy,
        })),
      })

      await updateAssignment(
        makeFormData({
          assignment_id: 'a1',
          meeting_id: 'm1',
          role_name: 'Speech 1',
          member_id: '',
          speech_level: 'F1',
          speech_title: 'Old Title',
          speech_length: '6 - 8 minutes',
        }),
      )

      expect(updateSpy).toHaveBeenLastCalledWith({
        role_name: 'Speech 1',
        member_id: null,
        speech_level: null,
        speech_title: null,
        speech_length: null,
        assignment_source: 'volunteer',
      })

      await updateAssignment(
        makeFormData({
          assignment_id: 'a1',
          meeting_id: 'm1',
          role_name: 'Topics Chair',
          member_id: 'u1',
          speech_level: 'F1',
          speech_title: 'Old Title',
          speech_length: '6 - 8 minutes',
        }),
      )

      // member_id did not change (still u1) -> preserves existing assignment_source
      expect(updateSpy).toHaveBeenLastCalledWith({
        role_name: 'Topics Chair',
        member_id: 'u1',
        speech_level: null,
        speech_title: null,
        speech_length: null,
      })
    })

    it('persists speech details when updating a speech role with an assigned member', async () => {
      const updateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const updateFirstEq = vi.fn(() => ({ eq: updateFinalEq }))
      const updateSpy = vi.fn(() => ({ eq: updateFirstEq }))

      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                neq: vi.fn(() => ({
                  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
                })),
                maybeSingle: vi.fn().mockResolvedValue({ data: { member_id: null }, error: null }),
              })),
            })),
          })),
          update: updateSpy,
        })),
      })

      const res = await updateAssignment(
        makeFormData({
          assignment_id: 'a1',
          meeting_id: 'm1',
          role_name: 'Speech 1',
          member_id: 'u1',
          speech_level: 'f2',
          speech_title: 'My Speech',
          speech_length: '5 - 7 minutes',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(updateSpy).toHaveBeenCalledWith({
        role_name: 'Speech 1',
        member_id: 'u1',
        speech_level: 'F2',
        speech_title: 'My Speech',
        speech_length: '5 - 7 minutes',
        assignment_source: 'admin',
      })
    })
  })

  describe('quickAssignMember', () => {
    it('assigns an open role, reassigns, and unassigns while clearing stale speech details', async () => {
      const updateFinalEq = vi.fn().mockResolvedValue({ error: null })
      const updateFirstEq = vi.fn(() => ({ eq: updateFinalEq }))
      const updateSpy = vi.fn(() => ({ eq: updateFirstEq }))

      mocks.createClient
        .mockResolvedValueOnce({
          from: vi.fn(() => ({
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  single: vi.fn().mockResolvedValue({
                    data: { member_id: null, role_name: 'Timekeeper' },
                    error: null,
                  }),
                })),
              })),
            })),
            update: updateSpy,
          })),
        })
        .mockResolvedValueOnce({
          from: vi.fn(() => ({
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  single: vi.fn().mockResolvedValue({
                    data: { member_id: 'u1', role_name: 'Timekeeper' },
                    error: null,
                  }),
                })),
              })),
            })),
            update: updateSpy,
          })),
        })
        .mockResolvedValueOnce({
          from: vi.fn(() => ({
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  single: vi.fn().mockResolvedValue({
                    data: { member_id: 'u2', role_name: 'Timekeeper' },
                    error: null,
                  }),
                })),
              })),
            })),
            update: updateSpy,
          })),
        })

      expect(await quickAssignMember('a1', 'm1', 'u1')).toEqual({ ok: true })
      expect(updateSpy).toHaveBeenNthCalledWith(1, {
        member_id: 'u1',
        speech_title: null,
        speech_level: null,
        speech_length: null,
        assignment_source: 'admin',
      })

      expect(await quickAssignMember('a1', 'm1', 'u2')).toEqual({ ok: true })
      expect(updateSpy).toHaveBeenNthCalledWith(2, {
        member_id: 'u2',
        speech_title: null,
        speech_level: null,
        speech_length: null,
        assignment_source: 'admin',
      })

      expect(await quickAssignMember('a1', 'm1', null)).toEqual({ ok: true })
      expect(updateSpy).toHaveBeenNthCalledWith(3, {
        member_id: null,
        speech_title: null,
        speech_level: null,
        speech_length: null,
        assignment_source: 'volunteer',
      })
    })
  })

  describe('addCustomRole', () => {
    it('rejects empty role names', async () => {
      mocks.createClient.mockResolvedValueOnce({ from: vi.fn() })

      const res = await addCustomRole(
        makeFormData({
          meeting_id: 'm1',
          role_name: ' ',
        }),
      )

      expect(res).toEqual({ error: 'Role name cannot be empty.' })
    })

    it('rejects duplicate role names', async () => {
      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn().mockResolvedValue({ data: [{ id: 'a9' }], error: null }),
              })),
            })),
          })),
        })),
      })

      const res = await addCustomRole(
        makeFormData({
          meeting_id: 'm1',
          role_name: 'Timekeeper',
        }),
      )

      expect(res).toEqual({
        error: 'A role named "Timekeeper" already exists in this meeting.',
      })
    })

    it('inserts role with optional member_id and appends sort_order after current max', async () => {
      const insertSpy = vi.fn(() => ({
        select: vi.fn(() => ({
          single: vi.fn().mockResolvedValue({ data: { id: 'a-new' }, error: null }),
        })),
      }))

      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn(() => ({
          select: vi.fn((cols: string) => {
            if (cols === 'sort_order') {
              return {
                eq: vi.fn(() => ({
                  order: vi.fn(() => ({
                    limit: vi.fn().mockResolvedValue({ data: [{ sort_order: 7 }], error: null }),
                  })),
                })),
              }
            }
            return {
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
                })),
              })),
            }
          }),
          insert: insertSpy,
        })),
      })

      const res = await addCustomRole(
        makeFormData({
          meeting_id: 'm1',
          role_name: 'Guest Speaker',
          member_id: 'u3',
        }),
      )

      expect(res).toEqual({ ok: true })
      expect(insertSpy).toHaveBeenCalledWith({
        meeting_id: 'm1',
        role_name: 'Guest Speaker',
        member_id: 'u3',
        assignment_source: 'admin',
        sort_order: 8,
      })
    })
  })

  describe('reorderRoles', () => {
    it('propagates checkAdmin rejection for non-admins', async () => {
      mocks.checkAdmin.mockRejectedValueOnce(new Error('Unauthorized'))
      await expect(reorderRoles('m1', ['a1', 'a2'])).rejects.toThrow('Unauthorized')
    })

    it('rejects duplicate role identifiers', async () => {
      mocks.createClient.mockResolvedValueOnce({ from: vi.fn() })
      const res = await reorderRoles('m1', ['a1', 'a1'])
      expect(res).toEqual({ error: 'Duplicate role identifiers provided.' })
    })

    it('rejects cross-meeting or mismatched role IDs', async () => {
      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({
              data: [{ id: 'a1' }, { id: 'a2' }],
              error: null,
            }),
          })),
        })),
      })

      const resCross = await reorderRoles('m1', ['a1', 'other-meeting-id'])
      expect(resCross.error).toContain('out of date or contains invalid roles')

      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({
              data: [{ id: 'a1' }, { id: 'a2' }],
              error: null,
            }),
          })),
        })),
      })

      const resMissing = await reorderRoles('m1', ['a1'])
      expect(resMissing.error).toContain('out of date or contains invalid roles')
    })

    it('updates sort_order sequentially scoped to meeting_id and revalidates paths', async () => {
      const updates: Array<{ sort_order: number; id: string; meetingId: string }> = []
      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({
              data: [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }],
              error: null,
            }),
          })),
          update: vi.fn((payload: { sort_order: number }) => ({
            eq: vi.fn((_col: string, id: string) => ({
              eq: vi.fn((_col2: string, meetingId: string) => {
                updates.push({ sort_order: payload.sort_order, id, meetingId })
                return Promise.resolve({ error: null })
              }),
            })),
          })),
        })),
      })

      const res = await reorderRoles('m1', ['a3', 'a1', 'a2'])
      expect(res).toEqual({ ok: true })
      expect(updates).toEqual([
        { sort_order: 0, id: 'a3', meetingId: 'm1' },
        { sort_order: 1, id: 'a1', meetingId: 'm1' },
        { sort_order: 2, id: 'a2', meetingId: 'm1' },
      ])
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/admin/meetings/m1')
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/admin/meetings/m1/summary')
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/member/dashboard')
    })
  })

  describe('confirmRandomAssignments', () => {
    it('propagates checkAdmin rejection for non-admins', async () => {
      mocks.checkAdmin.mockRejectedValueOnce(new Error('Unauthorized'))

      await expect(
        confirmRandomAssignments(
          makeFormData({
            meeting_id: 'm1',
            assignments: JSON.stringify([{ assignment_id: 'a1', member_id: 'u1' }]),
            notify_members: 'false',
          }),
        ),
      ).rejects.toThrow('Unauthorized')
    })

    it('rejects duplicate member assignments in the payload', async () => {
      mocks.createClient.mockResolvedValueOnce({ from: vi.fn() })

      const res = await confirmRandomAssignments(
        makeFormData({
          meeting_id: 'm1',
          assignments: JSON.stringify([
            { assignment_id: 'a1', member_id: 'u1' },
            { assignment_id: 'a2', member_id: 'u1' },
          ]),
          notify_members: 'false',
        }),
      )

      expect(res).toEqual({
        error: 'A member cannot be assigned to more than one role in the same session.',
      })
    })

    it('rejects speech roles and already-filled slots', async () => {
      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn((table: string) => {
          if (table === 'meetings') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  single: vi.fn().mockResolvedValue({
                    data: { id: 'm1', meeting_date: '2026-07-07' },
                    error: null,
                  }),
                })),
              })),
            }
          }
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({
                data: [{ id: 's1', role_name: 'Speech 1', member_id: null }],
                error: null,
              }),
            })),
          }
        }),
      })

      const resSpeech = await confirmRandomAssignments(
        makeFormData({
          meeting_id: 'm1',
          assignments: JSON.stringify([{ assignment_id: 's1', member_id: 'u1' }]),
          notify_members: 'false',
        }),
      )
      expect(resSpeech).toEqual({
        error: 'Cannot randomly assign speech slot "Speech 1".',
      })

      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn((table: string) => {
          if (table === 'meetings') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  single: vi.fn().mockResolvedValue({
                    data: { id: 'm1', meeting_date: '2026-07-07' },
                    error: null,
                  }),
                })),
              })),
            }
          }
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({
                data: [{ id: 'tk', role_name: 'Timekeeper', member_id: 'u2' }],
                error: null,
              }),
            })),
          }
        }),
      })

      const resFilled = await confirmRandomAssignments(
        makeFormData({
          meeting_id: 'm1',
          assignments: JSON.stringify([{ assignment_id: 'tk', member_id: 'u1' }]),
          notify_members: 'false',
        }),
      )
      expect(resFilled).toEqual({
        error: 'Role "Timekeeper" has already been filled. Refresh and draw again.',
      })
    })

    it('rejects assigning a member who already holds a role in the meeting', async () => {
      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn((table: string) => {
          if (table === 'meetings') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  single: vi.fn().mockResolvedValue({
                    data: { id: 'm1', meeting_date: '2026-07-07' },
                    error: null,
                  }),
                })),
              })),
            }
          }
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({
                data: [
                  { id: 's1', role_name: 'Speech 1', member_id: 'u1' },
                  { id: 'tk', role_name: 'Timekeeper', member_id: null },
                ],
                error: null,
              }),
            })),
          }
        }),
      })

      const res = await confirmRandomAssignments(
        makeFormData({
          meeting_id: 'm1',
          assignments: JSON.stringify([{ assignment_id: 'tk', member_id: 'u1' }]),
          notify_members: 'false',
        }),
      )
      expect(res).toEqual({
        error: 'One or more selected members already hold a role in this session.',
      })
    })

    it('confirms valid assignments with assignment_source random and clears unavailability', async () => {
      const updateSpy = vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            is: vi.fn(() => ({
              select: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { id: 'tk' }, error: null }),
              })),
            })),
          })),
        })),
      }))
      const deleteUnavailSpy = vi.fn(() => ({
        eq: vi.fn(() => ({
          in: vi.fn().mockResolvedValue({ error: null }),
        })),
      }))

      mocks.createClient.mockResolvedValueOnce({
        from: vi.fn((table: string) => {
          if (table === 'meetings') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  single: vi.fn().mockResolvedValue({
                    data: { id: 'm1', meeting_date: '2026-07-07' },
                    error: null,
                  }),
                })),
              })),
            }
          }
          if (table === 'meeting_assignments') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn().mockResolvedValue({
                  data: [{ id: 'tk', role_name: 'Timekeeper', member_id: null }],
                  error: null,
                }),
              })),
              update: updateSpy,
            }
          }
          if (table === 'profiles') {
            return {
              select: vi.fn(() => ({
                in: vi.fn().mockResolvedValue({
                  data: [{ id: 'u1', full_name: 'Alice', is_active: true }],
                  error: null,
                }),
              })),
            }
          }
          if (table === 'meeting_unavailability') {
            return { delete: deleteUnavailSpy }
          }
          return {}
        }),
      })

      const res = await confirmRandomAssignments(
        makeFormData({
          meeting_id: 'm1',
          assignments: JSON.stringify([{ assignment_id: 'tk', member_id: 'u1' }]),
          notify_members: 'false',
        }),
      )

      expect(res).toEqual({ ok: true, assignedCount: 1 })
      expect(updateSpy).toHaveBeenCalledWith({
        member_id: 'u1',
        assignment_source: 'random',
      })
      expect(deleteUnavailSpy).toHaveBeenCalled()
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/admin/meetings/m1')
      expect(mocks.revalidatePath).toHaveBeenCalledWith('/member/dashboard')
    })
  })
})
