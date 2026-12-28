'use server'

import { createServiceClient } from '@/utils/supabase/service'
import {
  sendAdminRegistrationAlertEmail,
  sendRegistrationReceiptEmail,
} from '@/lib/email'
import {
  isDuplicateUserError,
  validateRegistrationInput,
  type RegisterState,
} from './validation'

export async function registerMember(
  _prevState: RegisterState,
  formData: FormData,
): Promise<RegisterState> {
  // Honeypot — bots fill this; silently report success without creating anything
  const honeypot = (formData.get('website') as string | null) ?? ''
  if (honeypot.trim().length > 0) {
    return { success: true, error: null, firstName: 'there' }
  }

  const validation = validateRegistrationInput({
    firstName: formData.get('first_name') as string | null,
    lastName: formData.get('last_name') as string | null,
    email: formData.get('email') as string | null,
    password: formData.get('password') as string | null,
    phone: formData.get('phone') as string | null,
    note: formData.get('note') as string | null,
  })

  if (!validation.ok) {
    return { success: false, error: validation.error }
  }

  const { firstName, fullName, email, password, phone, note } = validation.data
  const serviceClient = createServiceClient()

  // email_confirm: false keeps unapproved accounts completely unable to obtain a session
  const { data: created, error: createError } = await serviceClient.auth.admin.createUser({
    email,
    password,
    email_confirm: false,
    user_metadata: { full_name: fullName },
  })

  if (createError || !created?.user) {
    if (isDuplicateUserError(createError)) {
      return {
        success: false,
        duplicate: true,
        error:
          "We couldn't create a new account with that email. If you already registered or received an invite, try signing in or resetting your password.",
      }
    }
    console.error('[register] createUser failed:', createError?.message)
    return {
      success: false,
      error: 'Could not create your account right now. Please try again.',
    }
  }

  const { error: profileError } = await serviceClient.from('profiles').upsert({
    id: created.user.id,
    full_name: fullName,
    contact_email: email,
    phone,
    registration_note: note,
    approval_status: 'pending',
    registered_at: new Date().toISOString(),
    is_active: false,
    club_roles: [],
    is_admin: false,
  })

  if (profileError) {
    console.error('[register] profile upsert failed:', profileError.message, profileError.details)
    // Roll back the auth user so we don't leave an orphaned account
    const { error: cleanupError } = await serviceClient.auth.admin.deleteUser(created.user.id)
    if (cleanupError) {
      console.error('[register] auth user rollback failed:', cleanupError.message)
    }
    return {
      success: false,
      error: 'Could not finish setting up your registration. Please try again.',
    }
  }

  // Resolve active admin email addresses, falling back to ADMIN_EMAIL
  let adminRecipients: string[] = []
  try {
    const { data: admins } = await serviceClient
      .from('profiles')
      .select('contact_email')
      .eq('is_admin', true)
      .eq('is_active', true)

    adminRecipients = (admins ?? [])
      .map(a => (a.contact_email as string | null)?.trim() ?? '')
      .filter(Boolean)
  } catch (err) {
    console.error('[register] failed to load admin recipients:', err)
  }

  if (adminRecipients.length === 0 && process.env.ADMIN_EMAIL) {
    adminRecipients = [process.env.ADMIN_EMAIL.trim()]
  }

  const emailResults = await Promise.allSettled([
    sendRegistrationReceiptEmail(email, firstName),
    sendAdminRegistrationAlertEmail(adminRecipients, {
      fullName,
      email,
      phone,
      note,
    }),
  ])

  for (const result of emailResults) {
    if (result.status === 'rejected') {
      console.error('[register] notification email failed:', result.reason)
    }
  }

  return { success: true, error: null, firstName }
}
