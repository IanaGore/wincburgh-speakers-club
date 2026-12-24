'use server'

import { createClient } from '@/utils/supabase/server'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { recordUsageEvent } from '@/lib/usage/server'

export async function forgotPassword(formData: FormData) {
  const email = formData.get('email') as string
  const supabase = await createClient()
  
  const headersList = await headers()
  const host = headersList.get('host')
  const protocol = process.env.NODE_ENV === 'development' ? 'http' : 'https'
  const origin = `${protocol}://${host}`

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  })

  if (error) {
    return redirect('/forgot-password?message=Could not send reset link')
  }

  await recordUsageEvent({
    scope: 'portal',
    actor_role: 'public',
    event_type: 'password_reset_requested',
  })

  return redirect('/forgot-password?success=Check your email for the password reset link')
}
