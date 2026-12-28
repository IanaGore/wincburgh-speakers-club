import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  checkAdmin: vi.fn(),
  createServiceClient: vi.fn(),
  revalidatePath: vi.fn(),
  sendRegistrationApprovedEmail: vi.fn(),
  sendRegistrationDeclinedEmail: vi.fn(),
}))

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/headers', () => ({ headers: vi.fn() }))
vi.mock('@/utils/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/utils/supabase/auth-helpers', () => ({ checkAdmin: mocks.checkAdmin }))
vi.mock('@/utils/supabase/service', () => ({ createServiceClient: mocks.createServiceClient }))
vi.mock('./bulk-invites', () => ({
  parseBulkInviteFile: vi.fn(),
  queueBulkInviteProcessor: vi.fn(),
}))
vi.mock('@/lib/email', () => ({
  sendInviteEmail: vi.fn(),
  sendRegistrationApprovedEmail: mocks.sendRegistrationApprovedEmail,
  sendRegistrationDeclinedEmail: mocks.sendRegistrationDeclinedEmail,
}))

import { approveMember, declineMember } from './actions'

function makeServiceClientMock(profile: {
  id: string
  full_name: string
  contact_email: string
  approval_status: 'pending' | 'approved'
} | null) {
  const updateUserById = vi.fn().mockResolvedValue({ error: null })
  const deleteUser = vi.fn().mockResolvedValue({ error: null })
  const profileUpdateEq2 = vi.fn().mockResolvedValue({ error: null })
  const profileUpdateEq1 = vi.fn(() => ({ eq: profileUpdateEq2 }))
  const profileUpdate = vi.fn(() => ({ eq: profileUpdateEq1 }))
  const profileDeleteEq2 = vi.fn().mockResolvedValue({ error: null })
  const profileDeleteEq1 = vi.fn(() => ({ eq: profileDeleteEq2 }))
  const profileDelete = vi.fn(() => ({ eq: profileDeleteEq1 }))
  const signupsUpdateNeq = vi.fn().mockResolvedValue({ error: null })
  const signupsUpdateEq = vi.fn(() => ({ neq: signupsUpdateNeq }))
  const signupsUpdate = vi.fn(() => ({ eq: signupsUpdateEq }))

  return {
    client: {
      auth: { admin: { updateUserById, deleteUser } },
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({ data: profile, error: profile ? null : { message: 'not found' } }),
              })),
            })),
            update: profileUpdate,
            delete: profileDelete,
          }
        }
        if (table === 'signups') {
          return { update: signupsUpdate }
        }
        throw new Error(`Unexpected table: ${table}`)
      }),
    },
    spies: { updateUserById, deleteUser, profileUpdate, profileDelete, signupsUpdate },
  }
}

describe('approveMember', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.checkAdmin.mockResolvedValue({ id: 'admin-id' })
  })

  it('rejects non-admin callers', async () => {
    mocks.checkAdmin.mockRejectedValueOnce(new Error('Unauthorized'))
    const fd = new FormData()
    fd.set('member_id', 'user-1')
    fd.set('role', 'Member')
    await expect(approveMember(fd)).rejects.toThrow('Unauthorized')
    expect(mocks.createServiceClient).not.toHaveBeenCalled()
  })

  it('rejects invalid roles', async () => {
    const fd = new FormData()
    fd.set('member_id', 'user-1')
    fd.set('role', 'President')
    await expect(approveMember(fd)).rejects.toThrow('Invalid approval request')
  })

  it('confirms user, activates profile, converts matching signups, and emails applicant', async () => {
    const mock = makeServiceClientMock({
      id: 'user-1',
      full_name: 'Jane Doe',
      contact_email: 'Jane@Club.UK',
      approval_status: 'pending',
    })
    mocks.createServiceClient.mockReturnValue(mock.client)
    mocks.sendRegistrationApprovedEmail.mockResolvedValue(undefined)

    const fd = new FormData()
    fd.set('member_id', 'user-1')
    fd.set('role', 'Member')
    await approveMember(fd)

    expect(mock.spies.updateUserById).toHaveBeenCalledWith('user-1', { email_confirm: true })
    expect(mock.spies.profileUpdate).toHaveBeenCalledWith({
      approval_status: 'approved',
      is_active: true,
      club_roles: ['Member'],
    })
    expect(mock.spies.signupsUpdate).toHaveBeenCalledWith({ status: 'converted' })
    expect(mocks.sendRegistrationApprovedEmail).toHaveBeenCalledWith('jane@club.uk', 'Jane')
  })
})

describe('declineMember', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.checkAdmin.mockResolvedValue({ id: 'admin-id' })
  })

  it('refuses to delete an already-approved account', async () => {
    const mock = makeServiceClientMock({
      id: 'user-approved',
      full_name: 'Existing Member',
      contact_email: 'member@club.uk',
      approval_status: 'approved',
    })
    mocks.createServiceClient.mockReturnValue(mock.client)

    await expect(declineMember('user-approved', false)).rejects.toThrow('Only pending registrations can be declined')
    expect(mock.spies.deleteUser).not.toHaveBeenCalled()
    expect(mock.spies.profileDelete).not.toHaveBeenCalled()
  })

  it('deletes pending user without sending email when checkbox is unchecked', async () => {
    const mock = makeServiceClientMock({
      id: 'user-pending',
      full_name: 'Random Spam',
      contact_email: 'spam@club.uk',
      approval_status: 'pending',
    })
    mocks.createServiceClient.mockReturnValue(mock.client)

    await declineMember('user-pending', false)

    expect(mock.spies.deleteUser).toHaveBeenCalledWith('user-pending')
    expect(mock.spies.profileDelete).toHaveBeenCalled()
    expect(mocks.sendRegistrationDeclinedEmail).not.toHaveBeenCalled()
  })

  it('sends polite email when checkbox is checked', async () => {
    const mock = makeServiceClientMock({
      id: 'user-pending',
      full_name: 'Alex Visitor',
      contact_email: 'alex@visitor.uk',
      approval_status: 'pending',
    })
    mocks.createServiceClient.mockReturnValue(mock.client)
    mocks.sendRegistrationDeclinedEmail.mockResolvedValue(undefined)

    await declineMember('user-pending', true)

    expect(mock.spies.deleteUser).toHaveBeenCalledWith('user-pending')
    expect(mocks.sendRegistrationDeclinedEmail).toHaveBeenCalledWith('alex@visitor.uk', 'Alex')
  })
})
