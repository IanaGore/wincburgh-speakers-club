export type RegisterState = {
  success: boolean
  error: string | null
  firstName?: string
  duplicate?: boolean
}

export type ValidatedRegistrationInput = {
  firstName: string
  lastName: string
  fullName: string
  email: string
  password: string
  phone: string | null
  note: string | null
}

export type RegistrationValidationResult =
  | { ok: true; data: ValidatedRegistrationInput }
  | { ok: false; error: string }

const EMAIL_RE = /^\S+@\S+\.\S+$/

export function validateRegistrationInput(raw: {
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  password?: string | null
  phone?: string | null
  note?: string | null
}): RegistrationValidationResult {
  const firstName = (raw.firstName ?? '').trim()
  const lastName = (raw.lastName ?? '').trim()
  const email = (raw.email ?? '').trim().toLowerCase()
  const password = raw.password ?? ''
  const phone = (raw.phone ?? '').trim()
  const note = (raw.note ?? '').trim()

  if (!firstName || firstName.length > 100) {
    return { ok: false, error: 'Please enter your first name (up to 100 characters).' }
  }
  if (!lastName || lastName.length > 100) {
    return { ok: false, error: 'Please enter your last name (up to 100 characters).' }
  }
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return { ok: false, error: 'Please enter a valid email address.' }
  }
  if (!password || password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters.' }
  }
  if (password.length > 128) {
    return { ok: false, error: 'Password must be 128 characters or fewer.' }
  }
  if (phone.length > 30) {
    return { ok: false, error: 'Phone number must be 30 characters or fewer.' }
  }
  if (note.length > 500) {
    return { ok: false, error: 'Your note must be 500 characters or fewer.' }
  }

  return {
    ok: true,
    data: {
      firstName,
      lastName,
      fullName: `${firstName} ${lastName}`.trim(),
      email,
      password,
      phone: phone || null,
      note: note || null,
    },
  }
}

export function isDuplicateUserError(error: { status?: number; code?: string; message?: string } | null): boolean {
  if (!error) return false
  if (error.status === 422 || error.code === 'email_exists') return true
  return /already been registered|already exists|duplicate/i.test(error.message ?? '')
}
