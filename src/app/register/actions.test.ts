import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createServiceClient: vi.fn(),
  sendRegistrationReceiptEmail: vi.fn(),
  sendAdminRegistrationAlertEmail: vi.fn(),
}))

vi.mock('@/utils/supabase/service', () => ({
  createServiceClient: mocks.createServiceClient,
}))
vi.mock('@/lib/email', () => ({
  sendRegistrationReceiptEmail: mocks.sendRegistrationReceiptEmail,
  sendAdminRegistrationAlertEmail: mocks.sendAdminRegistrationAlertEmail,
}))

import { registerMember } from './actions'
import { validateRegistrationInput } from './validation'

function makeFormData(entries: Record<string, string>) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(entries)) fd.set(k, v)
  return fd
}

function createServiceClientMock({
  createUserResult = { data: { user: { id: 'new-user-id' } }, error: null },
  upsertError = null,
  admins = [{ contact_email: 'admin@club.uk' }],
}: {
  createUserResult?: { data: { user: { id: string } | null }; error: { status?: number; code?: string; message?: string } | null }
  upsertError?: { message: string; details?: string } | null
  admins?: Array<{ contact_email: string | null }>
} = {}) {
  const deleteUser = vi.fn().mockResolvedValue({ error: null })
  const createUser = vi.fn().mockResolvedValue(createUserResult)
  const upsert = vi.fn().mockResolvedValue({ error: upsertError })
  const selectEq2 = vi.fn().mockResolvedValue({ data: admins, error: null })
  const selectEq1 = vi.fn(() => ({ eq: selectEq2 }))
  const select = vi.fn(() => ({ eq: selectEq1 }))

  return {
    client: {
      auth: { admin: { createUser, deleteUser } },
      from: vi.fn(() => ({ upsert, select })),
    },
    spies: { createUser, deleteUser, upsert },
  }
}

describe('validateRegistrationInput', () => {
  it('rejects missing required fields and short password', () => {
    expect(validateRegistrationInput({ firstName: '', lastName: 'Smith', email: 'a@b.uk', password: 'password1' }).ok).toBe(false)
    expect(validateRegistrationInput({ firstName: 'Jane', lastName: ' ', email: 'a@b.uk', password: 'password1' }).ok).toBe(false)
    expect(validateRegistrationInput({ firstName: 'Jane', lastName: 'Smith', email: 'not-an-email', password: 'password1' }).ok).toBe(false)
    expect(validateRegistrationInput({ firstName: 'Jane', lastName: 'Smith', email: 'a@b.uk', password: 'short' }).ok).toBe(false)
  })

  it('normalises valid input and nulls optional empty fields', () => {
    const res = validateRegistrationInput({
      firstName: '  Jane ',
      lastName: ' Doe ',
      email: ' JANE@Club.UK ',
      password: 'password123',
      phone: '   ',
      note: '',
    })
    expect(res).toEqual({
      ok: true,
      data: {
        firstName: 'Jane',
        lastName: 'Doe',
        fullName: 'Jane Doe',
        email: 'jane@club.uk',
        password: 'password123',
        phone: null,
        note: null,
      },
    })
  })
})

describe('registerMember', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.ADMIN_EMAIL
  })

  it('silently succeeds when honeypot is filled without creating accounts', async () => {
    const res = await registerMember(
      { success: false, error: null },
      makeFormData({
        website: 'http://spam.invalid',
        first_name: 'Bot',
        last_name: 'Spam',
        email: 'bot@spam.invalid',
        password: 'password123',
      }),
    )

    expect(res).toEqual({ success: true, error: null, firstName: 'there' })
    expect(mocks.createServiceClient).not.toHaveBeenCalled()
    expect(mocks.sendRegistrationReceiptEmail).not.toHaveBeenCalled()
    expect(mocks.sendAdminRegistrationAlertEmail).not.toHaveBeenCalled()
  })

  it('creates an unconfirmed auth user, pending profile, and notifies admins', async () => {
    const mock = createServiceClientMock({
      admins: [{ contact_email: 'president@club.uk' }, { contact_email: null }],
    })
    mocks.createServiceClient.mockReturnValue(mock.client)
    mocks.sendRegistrationReceiptEmail.mockResolvedValue(undefined)
    mocks.sendAdminRegistrationAlertEmail.mockResolvedValue(undefined)

    const res = await registerMember(
      { success: false, error: null },
      makeFormData({
        first_name: 'Jane',
        last_name: 'Doe',
        email: 'Jane@Club.UK',
        password: 'password123',
        phone: '07700 123456',
        note: 'Joined last Tuesday',
      }),
    )

    expect(res).toEqual({ success: true, error: null, firstName: 'Jane' })
    expect(mock.spies.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'jane@club.uk',
        email_confirm: false,
      }),
    )
    expect(mock.spies.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'new-user-id',
        full_name: 'Jane Doe',
        contact_email: 'jane@club.uk',
        phone: '07700 123456',
        registration_note: 'Joined last Tuesday',
        approval_status: 'pending',
        is_active: false,
        club_roles: [],
        is_admin: false,
      }),
    )
    expect(mocks.sendRegistrationReceiptEmail).toHaveBeenCalledWith('jane@club.uk', 'Jane')
    expect(mocks.sendAdminRegistrationAlertEmail).toHaveBeenCalledWith(
      ['president@club.uk'],
      expect.objectContaining({ fullName: 'Jane Doe', email: 'jane@club.uk' }),
    )
  })

  it('falls back to ADMIN_EMAIL when no active admin has contact_email', async () => {
    process.env.ADMIN_EMAIL = 'fallback@club.uk'
    const mock = createServiceClientMock({ admins: [{ contact_email: '' }] })
    mocks.createServiceClient.mockReturnValue(mock.client)
    mocks.sendRegistrationReceiptEmail.mockResolvedValue(undefined)
    mocks.sendAdminRegistrationAlertEmail.mockResolvedValue(undefined)

    await registerMember(
      { success: false, error: null },
      makeFormData({
        first_name: 'Sam',
        last_name: 'Lee',
        email: 'sam@club.uk',
        password: 'password123',
      }),
    )

    expect(mocks.sendAdminRegistrationAlertEmail).toHaveBeenCalledWith(
      ['fallback@club.uk'],
      expect.objectContaining({ email: 'sam@club.uk' }),
    )
  })

  it('returns a non-enumerating error when email already exists', async () => {
    const mock = createServiceClientMock({
      createUserResult: {
        data: { user: null },
        error: { status: 422, code: 'email_exists', message: 'User already registered' },
      },
    })
    mocks.createServiceClient.mockReturnValue(mock.client)

    const res = await registerMember(
      { success: false, error: null },
      makeFormData({
        first_name: 'Jane',
        last_name: 'Doe',
        email: 'existing@club.uk',
        password: 'password123',
      }),
    )

    expect(res.success).toBe(false)
    expect(res.duplicate).toBe(true)
    expect(res.error).toContain("We couldn't create a new account with that email")
    expect(mock.spies.upsert).not.toHaveBeenCalled()
  })

  it('rolls back auth user when profile upsert fails', async () => {
    const mock = createServiceClientMock({
      upsertError: { message: 'db failure' },
    })
    mocks.createServiceClient.mockReturnValue(mock.client)

    const res = await registerMember(
      { success: false, error: null },
      makeFormData({
        first_name: 'Jane',
        last_name: 'Doe',
        email: 'jane@club.uk',
        password: 'password123',
      }),
    )

    expect(res.success).toBe(false)
    expect(mock.spies.deleteUser).toHaveBeenCalledWith('new-user-id')
    expect(mocks.sendRegistrationReceiptEmail).not.toHaveBeenCalled()
  })
})
