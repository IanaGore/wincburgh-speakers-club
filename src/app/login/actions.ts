'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { recordUsageEvent } from '@/lib/usage/server'

export async function login(formData: FormData) {
  const supabase = await createClient()

  const credentials = {
    email: formData.get('email') as string,
    password: formData.get('password') as string,
  }

  const { data, error } = await supabase.auth.signInWithPassword(credentials)

  if (error || !data.user) {
    await recordUsageEvent({
      scope: 'portal',
      actor_role: 'public',
      event_type: 'login_failed',
    })
    redirect('/login?error=Invalid login credentials')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('is_admin')
    .eq('id', data.user.id)
    .single()

  await recordUsageEvent({
    scope: 'portal',
    actor_role: profile?.is_admin ? 'admin' : 'member',
    event_type: 'login_success',
  })

  revalidatePath('/', 'layout')
  redirect('/member/dashboard')
}

export async function logout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/')
}

