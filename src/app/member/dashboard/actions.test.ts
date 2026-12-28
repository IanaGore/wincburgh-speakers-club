import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
  syncAssignmentToSpeech: vi.fn(),
}))

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock('@/utils/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/lib/speech-sync', async () => {
  const actual = await vi.importActual<typeof import('@/lib/speech-sync')>('@/lib/speech-sync')
  return {
    ...actual,
    syncAssignmentToSpeech: mocks.syncAssignmentToSpeech,
  }
})

import { volunteerForRole } from './actions'

function makeSupabaseMock({
  user = { id: 'member-1' },
  isAdmin = false,
  slot,
  existingRoles = [],
}: {
  user?: { id: string } | null
  isAdmin?: boolean
  slot: { id: string; meeting_id: string; role_name: string; member_id: string | null } | null
  existingRoles?: Array<{ role_name: string }>
}) {
  const updateSingle = vi.fn().mockResolvedValue({
    data: slot
      ? {
          id: slot.id,
          meeting_id: slot.meeting_id,
          role_name: slot.role_name,
          meetings: { meeting_date: '2027-01-12' },
        }
      : null,
    error: null,
  })
  const updateSelect = vi.fn(() => ({ single: updateSingle }))
  const updateIs = vi.fn(() => ({ select: updateSelect }))
  const updateEq = vi.fn(() => ({ is: updateIs }))
  const update = vi.fn(() => ({ eq: updateEq }))
  const deleteEq2 = vi.fn().mockResolvedValue({ error: null })
  const deleteEq1 = vi.fn(() => ({ eq: deleteEq2 }))
  const remove = vi.fn(() => ({ eq: deleteEq1 }))

  return {
    client: {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user } }),
      },
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({ data: { is_admin: isAdmin }, error: null }),
              })),
            })),
          }
        }
        if (table === 'meeting_assignments') {
          return {
            select: vi.fn((cols: string) => {
              if (cols === 'role_name') {
                return {
                  eq: vi.fn(() => ({
                    eq: vi.fn().mockResolvedValue({ data: existingRoles, error: null }),
                  })),
                }
              }
              return {
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({ data: slot, error: null }),
                })),
              }
            }),
            update,
          }
        }
        if (table === 'meeting_unavailability') {
          return { delete: remove }
        }
        throw new Error(`Unexpected table: ${table}`)
      }),
    },
    spies: { update, remove },
  }
}

describe('volunteerForRole', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('allows a member who already holds a role to volunteer for another role on the same night', async () => {
    const mock = makeSupabaseMock({
      slot: { id: 'slot-judge', meeting_id: 'meeting-1', role_name: 'Judge 1', member_id: null },
      existingRoles: [{ role_name: 'Chairperson' }],
    })
    mocks.createClient.mockResolvedValue(mock.client)

    const fd = new FormData()
    fd.set('assignmentId', 'slot-judge')
    fd.set('meetingId', 'meeting-1')

    const res = await volunteerForRole(fd)
    expect(res).toEqual({ ok: true })
    expect(mock.spies.update).toHaveBeenCalledWith(
      expect.objectContaining({ member_id: 'member-1', assignment_source: 'volunteer' }),
    )
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/member/dashboard')
  })

  it('blocks evaluating your own paired speech', async () => {
    const mock = makeSupabaseMock({
      slot: { id: 'slot-eval-1', meeting_id: 'meeting-1', role_name: 'Evaluator 1', member_id: null },
      existingRoles: [{ role_name: 'Speech 1' }],
    })
    mocks.createClient.mockResolvedValue(mock.client)

    const fd = new FormData()
    fd.set('assignmentId', 'slot-eval-1')
    fd.set('meetingId', 'meeting-1')

    const res = await volunteerForRole(fd)
    expect(res).toEqual({ error: 'A speaker cannot evaluate their own speech.' })
    expect(mock.spies.update).not.toHaveBeenCalled()
  })

  it('blocks signing up for a speech slot you are already evaluating', async () => {
    const mock = makeSupabaseMock({
      slot: { id: 'slot-speech-1', meeting_id: 'meeting-1', role_name: 'Speech 1', member_id: null },
      existingRoles: [{ role_name: 'Evaluator 1' }],
    })
    mocks.createClient.mockResolvedValue(mock.client)

    const fd = new FormData()
    fd.set('assignmentId', 'slot-speech-1')
    fd.set('meetingId', 'meeting-1')

    const res = await volunteerForRole(fd)
    expect(res).toEqual({ error: 'You are already evaluating this speech slot.' })
    expect(mock.spies.update).not.toHaveBeenCalled()
  })

  it('returns a friendly error when the slot is already claimed', async () => {
    const mock = makeSupabaseMock({
      slot: { id: 'slot-timekeeper', meeting_id: 'meeting-1', role_name: 'Timekeeper', member_id: 'other-member' },
    })
    mocks.createClient.mockResolvedValue(mock.client)

    const fd = new FormData()
    fd.set('assignmentId', 'slot-timekeeper')
    fd.set('meetingId', 'meeting-1')

    const res = await volunteerForRole(fd)
    expect(res.error).toContain('already been claimed')
    expect(mock.spies.update).not.toHaveBeenCalled()
  })

  it('prevents non-admins from assigning roles to another member', async () => {
    const mock = makeSupabaseMock({
      isAdmin: false,
      slot: { id: 'slot-judge', meeting_id: 'meeting-1', role_name: 'Judge 1', member_id: null },
    })
    mocks.createClient.mockResolvedValue(mock.client)

    const fd = new FormData()
    fd.set('assignmentId', 'slot-judge')
    fd.set('meetingId', 'meeting-1')
    fd.set('target_member_id', 'member-2')

    const res = await volunteerForRole(fd)
    expect(res).toEqual({ error: 'Only admins can assign roles to other members.' })
    expect(mock.spies.update).not.toHaveBeenCalled()
  })
})
