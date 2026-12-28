'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'
import {
  extractEvaluatorSlotNumber,
  extractSpeechSlotNumber,
} from '@/lib/role-picker'
import {
  extractMeetingDate,
  isSpeechRoleName,
  syncAssignmentToSpeech,
  unlinkSpeechFromAssignment,
} from '@/lib/speech-sync'

export async function volunteerForRole(
  formData: FormData,
): Promise<{ ok?: boolean; error?: string }> {
  const assignmentId = formData.get('assignmentId') as string
  const targetMemberId = formData.get('target_member_id') as string | null
  const speech_title = (formData.get('speech_title') as string | null)?.trim() || null
  const speech_level = (formData.get('speech_level') as string | null)?.trim() || null
  const speech_length = (formData.get('speech_length') as string | null)?.trim() || null

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Please sign in to volunteer for a role.' }

  // Only admins may assign a role to another member
  let memberId = user.id
  let isAdminAssigningOther = false
  if (targetMemberId && targetMemberId.trim() && targetMemberId !== user.id) {
    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('is_admin')
      .eq('id', user.id)
      .single()
    if (!callerProfile?.is_admin) {
      return { error: 'Only admins can assign roles to other members.' }
    }
    memberId = targetMemberId
    isAdminAssigningOther = true
  }

  // Load the target slot to check availability and paired self-evaluation conflict
  const { data: slot, error: slotError } = await supabase
    .from('meeting_assignments')
    .select('id, meeting_id, role_name, member_id')
    .eq('id', assignmentId)
    .maybeSingle()

  if (slotError || !slot) {
    return { error: 'Role not found.' }
  }
  if (slot.member_id !== null) {
    return { error: 'This role has already been claimed. Refresh to see the latest lineup.' }
  }

  // Members may hold multiple roles on the same night, except evaluating their own paired speech
  const evalNum = extractEvaluatorSlotNumber(slot.role_name)
  const speechNum = extractSpeechSlotNumber(slot.role_name)
  if (evalNum !== null || speechNum !== null) {
    const { data: existingRoles } = await supabase
      .from('meeting_assignments')
      .select('role_name')
      .eq('meeting_id', slot.meeting_id)
      .eq('member_id', memberId)

    for (const r of existingRoles ?? []) {
      if (evalNum !== null && extractSpeechSlotNumber(r.role_name) === evalNum) {
        return { error: 'A speaker cannot evaluate their own speech.' }
      }
      if (speechNum !== null && extractEvaluatorSlotNumber(r.role_name) === speechNum) {
        return { error: 'You are already evaluating this speech slot.' }
      }
    }
  }

  const { data: updated, error } = await supabase
    .from('meeting_assignments')
    .update({
      member_id: memberId,
      speech_title,
      speech_level,
      speech_length,
      assignment_source: isAdminAssigningOther ? 'admin' : 'volunteer',
    })
    .eq('id', assignmentId)
    .is('member_id', null) // Prevents overwriting an already-claimed slot
    .select('id, meeting_id, role_name, meetings(meeting_date)')
    .single()

  if (error || !updated) {
    console.error(error)
    return { error: 'Could not claim this role — it may have just been taken. Please try again.' }
  }

  // Volunteering automatically clears any prior unavailability mark for this meeting
  await supabase
    .from('meeting_unavailability')
    .delete()
    .eq('meeting_id', updated.meeting_id)
    .eq('member_id', memberId)

  if (isSpeechRoleName(updated.role_name)) {
    await syncAssignmentToSpeech(supabase, {
      assignmentId: updated.id,
      meetingId: updated.meeting_id,
      roleName: updated.role_name,
      memberId,
      speechTitle: speech_title,
      speechLevel: speech_level,
      speechLength: speech_length,
      meetingDate: extractMeetingDate(updated.meetings),
    })
  }

  revalidatePath('/member/dashboard')
  revalidatePath('/member/speeches')
  revalidatePath('/member/profile')
  revalidatePath(`/admin/meetings/${updated.meeting_id}`)
  return { ok: true }
}

export async function updateSpeechDetails(formData: FormData) {
  const assignmentId = formData.get('assignmentId') as string
  const speech_title = (formData.get('speech_title') as string | null)?.trim() || null
  const speech_level = (formData.get('speech_level') as string | null)?.trim() || null
  const speech_length = (formData.get('speech_length') as string | null)?.trim() || null

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { data: updated, error } = await supabase
    .from('meeting_assignments')
    .update({
      speech_title,
      speech_level,
      speech_length,
    })
    .eq('id', assignmentId)
    .eq('member_id', user.id) // Can only edit own slot
    .select('id, meeting_id, role_name, meetings(meeting_date)')
    .single()

  if (error || !updated) {
    console.error(error)
    throw new Error('Failed to update speech details')
  }

  await syncAssignmentToSpeech(supabase, {
    assignmentId: updated.id,
    meetingId: updated.meeting_id,
    roleName: updated.role_name,
    memberId: user.id,
    speechTitle: speech_title,
    speechLevel: speech_level,
    speechLength: speech_length,
    meetingDate: extractMeetingDate(updated.meetings),
  })

  revalidatePath('/member/dashboard')
  revalidatePath('/member/speeches')
  revalidatePath('/member/profile')
}

export async function dropRole(formData: FormData) {
  const assignmentId = formData.get('assignmentId') as string

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  // Unlink speech first so private prep notes or custom details are preserved as a planned draft
  await unlinkSpeechFromAssignment(supabase, assignmentId)

  const { error } = await supabase
    .from('meeting_assignments')
    .update({
      member_id: null,
      speech_title: null,
      speech_level: null,
      speech_length: null,
      assignment_source: 'volunteer',
    })
    .eq('id', assignmentId)
    .eq('member_id', user.id) // Ensures they can only drop their own role

  if (error) {
    console.error(error)
    throw new Error('Failed to drop role')
  }

  revalidatePath('/member/dashboard')
  revalidatePath('/member/speeches')
  revalidatePath('/member/profile')
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function toggleMeetingUnavailability(
  formData: FormData,
): Promise<{ ok?: boolean; unavailable?: boolean; error?: string }> {
  const meetingId = String(formData.get('meetingId') ?? '').trim()
  if (!UUID_REGEX.test(meetingId)) {
    return { error: 'Invalid meeting identifier.' }
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Please sign in to update your availability.' }

  // Members with a role assigned for this meeting must drop it first
  const { data: assignedRole } = await supabase
    .from('meeting_assignments')
    .select('id')
    .eq('meeting_id', meetingId)
    .eq('member_id', user.id)
    .limit(1)

  if (assignedRole && assignedRole.length > 0) {
    return { error: 'Drop your assigned role first before marking yourself away.' }
  }

  const { data: existing, error: fetchError } = await supabase
    .from('meeting_unavailability')
    .select('meeting_id')
    .eq('meeting_id', meetingId)
    .eq('member_id', user.id)
    .maybeSingle()

  if (fetchError) {
    console.error('Fetch unavailability error:', fetchError)
    return { error: 'Could not check your availability. Please try again.' }
  }

  if (existing) {
    const { error: deleteError } = await supabase
      .from('meeting_unavailability')
      .delete()
      .eq('meeting_id', meetingId)
      .eq('member_id', user.id)

    if (deleteError) {
      console.error('Delete unavailability error:', deleteError)
      return { error: 'Could not clear away status. Please try again.' }
    }

    revalidatePath('/member/dashboard')
    revalidatePath(`/admin/meetings/${meetingId}`)
    return { ok: true, unavailable: false }
  }

  const { error: insertError } = await supabase
    .from('meeting_unavailability')
    .insert({ meeting_id: meetingId, member_id: user.id })

  if (insertError) {
    console.error('Insert unavailability error:', insertError)
    return { error: 'Could not mark you as away. Please try again.' }
  }

  revalidatePath('/member/dashboard')
  revalidatePath(`/admin/meetings/${meetingId}`)
  return { ok: true, unavailable: true }
}
