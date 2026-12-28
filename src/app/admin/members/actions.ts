'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'
import { createServiceClient } from '@/utils/supabase/service'
import { checkAdmin } from '@/utils/supabase/auth-helpers'
import { randomUUID } from 'crypto'
import {
  sendInviteEmail,
  sendRegistrationApprovedEmail,
  sendRegistrationDeclinedEmail,
} from '@/lib/email'
import { redirect } from 'next/navigation'
import { parseBulkInviteFile, queueBulkInviteProcessor } from './bulk-invites'
import { headers } from 'next/headers'

export async function toggleAdmin(formData: FormData) {
  await checkAdmin()
  const supabase = await createClient()

  const memberId = formData.get('member_id') as string
  const currentStatus = formData.get('is_admin') === 'true'

  const { error } = await supabase
    .from('profiles')
    .update({ is_admin: !currentStatus })
    .eq('id', memberId)

  if (error) {
    console.error("Failed to update admin status:", error)
    throw new Error("Failed to update admin status")
  }

  revalidatePath('/admin/members')
}

export async function updateMemberRoles(formData: FormData) {
  await checkAdmin()
  const supabase = await createClient()

  const memberId = formData.get('member_id') as string
  const clubRoles = formData.getAll('club_roles') as string[]

  const { error } = await supabase
    .from('profiles')
    .update({ club_roles: clubRoles })
    .eq('id', memberId)

  if (error) {
    console.error("Failed to update roles:", error)
    throw new Error("Failed to update roles")
  }

  revalidatePath('/admin/members')
  // club_roles drives the public president attribution (#30)
  revalidatePath('/')
  revalidatePath('/login')
}

export async function toggleActive(formData: FormData) {
  await checkAdmin()
  const supabase = await createClient()

  const memberId = formData.get('member_id') as string
  const currentStatus = formData.get('is_active') === 'true'

  const { error } = await supabase
    .from('profiles')
    .update({ is_active: !currentStatus })
    .eq('id', memberId)

  if (error) {
    console.error("Failed to update active status:", error)
    throw new Error("Failed to update active status")
  }

  revalidatePath('/admin/members')
}

export async function inviteMember(formData: FormData) {
  await checkAdmin()
  const supabase = await createClient()

  const firstName = (formData.get('first_name') as string)?.trim()
  const lastName = (formData.get('last_name') as string)?.trim() || null
  const email = (formData.get('email') as string)?.trim().toLowerCase()

  if (!firstName || !email || !/\S+@\S+\.\S+/.test(email)) {
    redirect('/admin/members?invite_error=invalid')
  }

  // Guard: account already exists
  const { data: existing } = await supabase
    .from('profiles')
    .select('id')
    .eq('contact_email', email)
    .maybeSingle()

  if (existing) {
    redirect('/admin/members?invite_error=duplicate')
  }

  // Create signups row
  const { data: signup, error: insertError } = await supabase
    .from('signups')
    .insert({
      first_name: firstName.slice(0, 100),
      last_name: lastName ? lastName.slice(0, 100) : null,
      email: email.slice(0, 254),
      source: 'admin_invite',
      status: 'pending',
    })
    .select('id')
    .single()

  if (insertError || !signup) {
    redirect('/admin/members?invite_error=failed')
  }

  // Generate token and send invite immediately
  const token = randomUUID()
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? ''
  const joinUrl = `${siteUrl}/join?token=${token}`

  await supabase.from('signups').update({
    conversion_token: token,
    conversion_token_expires_at: expiresAt.toISOString(),
    invite_sent_at: new Date().toISOString(),
    invite_count: 1,
  }).eq('id', signup.id)

  await sendInviteEmail(email, firstName, joinUrl, expiresAt)

  redirect(`/admin/members?invited=${encodeURIComponent(firstName)}`)
}

export async function previewBulkInvites(formData: FormData) {
  await checkAdmin()
  const supabase = await createClient()
  const file = formData.get('file') as File | null
  if (!file || file.size === 0) redirect('/admin/members?bulk_error=no_file')
  const ext = file.name.split('.').pop()?.toLowerCase()
  if (!ext || (ext !== 'csv' && ext !== 'xlsx')) redirect('/admin/members?bulk_error=bad_file')

  const parsed = await parseBulkInviteFile(file)
  const emails = parsed.rows.map(r => r.email)
  const dedupedRows = parsed.rows.filter((row, idx) => emails.indexOf(row.email) === idx)
  const duplicateCount = parsed.rows.length - dedupedRows.length

  const { data: existingMembers } = await supabase
    .from('profiles')
    .select('contact_email')
    .in('contact_email', dedupedRows.map(r => r.email))

  const existing = new Set((existingMembers ?? []).map(row => String(row.contact_email).toLowerCase()))

  const { data: existingSignups } = await supabase
    .from('signups')
    .select('email')
    .in('email', dedupedRows.map(r => r.email))

  const signupEmails = new Set((existingSignups ?? []).map(row => String(row.email).toLowerCase()))

  const { data: batch, error: batchError } = await supabase
    .from('bulk_invite_batches')
    .insert({
      file_name: file.name,
      file_type: ext,
      status: 'ready',
      row_count: parsed.rows.length,
      valid_count: dedupedRows.length,
      invalid_count: parsed.errors.length,
      skipped_count: duplicateCount + dedupedRows.filter(row => existing.has(row.email) || signupEmails.has(row.email)).length,
    })
    .select('id')
    .single()

  if (batchError || !batch) redirect('/admin/members?bulk_error=failed')

  const batchRows = dedupedRows.map(row => {
    const existingMember = existing.has(row.email)
    const existingSignup = signupEmails.has(row.email)
    const status = existingMember || existingSignup ? 'skipped' : 'pending'
    return {
      batch_id: batch.id,
      row_number: row.row_number,
      email: row.email,
      first_name: row.first_name,
      last_name: row.last_name,
      status,
      error: existingMember ? 'Already an existing member.' : existingSignup ? 'Invite already queued for this email.' : null,
    }
  })

  const { error: rowError } = await supabase.from('bulk_invite_batch_rows').insert(batchRows)
  if (rowError) redirect('/admin/members?bulk_error=failed')

  redirect(`/admin/members/bulk-invites?batch=${batch.id}`)
}

export async function sendBulkInvites(formData: FormData) {
  await checkAdmin()
  const supabase = await createClient()
  const requestHeaders = await headers()
  const batchId = (formData.get('batch_id') as string)?.trim()
  if (!batchId) redirect('/admin/members/bulk-invites?bulk_error=missing_batch')

  await supabase.from('bulk_invite_batches').update({ status: 'ready' }).eq('id', batchId)
  queueBulkInviteProcessor(batchId, requestHeaders.get('cookie'))
  revalidatePath('/admin/members')
  revalidatePath('/admin/members/bulk-invites')
}

export async function approveMember(formData: FormData) {
  await checkAdmin()

  const memberId = (formData.get('member_id') as string | null)?.trim()
  const role = (formData.get('role') as string | null)?.trim()

  if (!memberId || (role !== 'Member' && role !== 'Guest')) {
    throw new Error('Invalid approval request')
  }

  const serviceClient = createServiceClient()
  const { data: profile, error: fetchError } = await serviceClient
    .from('profiles')
    .select('id, full_name, contact_email, approval_status')
    .eq('id', memberId)
    .single()

  if (fetchError || !profile) {
    throw new Error('Pending registration not found')
  }

  if (profile.approval_status !== 'pending') {
    throw new Error('This account has already been approved')
  }

  const { error: authError } = await serviceClient.auth.admin.updateUserById(memberId, {
    email_confirm: true,
  })
  if (authError) {
    console.error('[approveMember] auth update failed:', authError.message)
    throw new Error('Could not confirm user account')
  }

  const { error: updateError } = await serviceClient
    .from('profiles')
    .update({
      approval_status: 'approved',
      is_active: true,
      club_roles: [role],
    })
    .eq('id', memberId)
    .eq('approval_status', 'pending')

  if (updateError) {
    console.error('[approveMember] profile update failed:', updateError.message)
    throw new Error('Could not approve member profile')
  }

  const email = (profile.contact_email as string | null)?.trim().toLowerCase()
  if (email) {
    const { error: signupUpdateError } = await serviceClient
      .from('signups')
      .update({ status: 'converted' })
      .eq('email', email)
      .neq('status', 'converted')

    if (signupUpdateError) {
      console.error('[approveMember] failed to mark signup converted:', signupUpdateError.message)
    }

    const firstName = (profile.full_name as string | null)?.trim().split(/\s+/)[0] || 'there'
    try {
      await sendRegistrationApprovedEmail(email, firstName)
    } catch (emailError) {
      console.error('[approveMember] approval email failed:', emailError)
    }
  }

  revalidatePath('/admin/members')
  revalidatePath('/admin/enquiries')
  revalidatePath('/')
  revalidatePath('/admin', 'layout')
}

export async function declineMember(memberId: string, sendPoliteEmail: boolean) {
  await checkAdmin()

  const trimmedId = memberId?.trim()
  if (!trimmedId) {
    throw new Error('Invalid member ID')
  }

  const serviceClient = createServiceClient()
  const { data: profile, error: fetchError } = await serviceClient
    .from('profiles')
    .select('id, full_name, contact_email, approval_status')
    .eq('id', trimmedId)
    .single()

  if (fetchError || !profile) {
    throw new Error('Pending registration not found')
  }

  // Safety guard: never allow declining/deleting an already-approved account
  if (profile.approval_status !== 'pending') {
    throw new Error('Only pending registrations can be declined')
  }

  const { error: authDeleteError } = await serviceClient.auth.admin.deleteUser(trimmedId)
  if (authDeleteError) {
    console.error('[declineMember] auth delete failed:', authDeleteError.message)
    throw new Error('Could not remove pending auth account')
  }

  // Ensure profile row is removed even if no ON DELETE CASCADE exists
  const { error: profileDeleteError } = await serviceClient
    .from('profiles')
    .delete()
    .eq('id', trimmedId)
    .eq('approval_status', 'pending')

  if (profileDeleteError) {
    console.error('[declineMember] profile delete failed:', profileDeleteError.message)
  }

  if (sendPoliteEmail) {
    const email = (profile.contact_email as string | null)?.trim().toLowerCase()
    if (email) {
      const firstName = (profile.full_name as string | null)?.trim().split(/\s+/)[0] || 'there'
      try {
        await sendRegistrationDeclinedEmail(email, firstName)
      } catch (emailError) {
        console.error('[declineMember] decline email failed:', emailError)
      }
    }
  }

  revalidatePath('/admin/members')
  revalidatePath('/admin', 'layout')
}
