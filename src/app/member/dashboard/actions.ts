'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'
import {
  extractMeetingDate,
  isSpeechRoleName,
  syncAssignmentToSpeech,
  unlinkSpeechFromAssignment,
} from '@/lib/speech-sync'

export async function volunteerForRole(formData: FormData) {
  const assignmentId = formData.get('assignmentId') as string
  const meetingId = formData.get('meetingId') as string | null
  const targetMemberId = formData.get('target_member_id') as string | null
  const speech_title = (formData.get('speech_title') as string | null)?.trim() || null
  const speech_level = (formData.get('speech_level') as string | null)?.trim() || null
  const speech_length = (formData.get('speech_length') as string | null)?.trim() || null

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  // Only admins may assign a role to another member
  let memberId = user.id
  if (targetMemberId && targetMemberId.trim() && targetMemberId !== user.id) {
    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('is_admin')
      .eq('id', user.id)
      .single()
    if (!callerProfile?.is_admin) throw new Error('Only admins can assign roles to other members.')
    memberId = targetMemberId
  }

  // Prevent the same member from holding multiple roles in the same meeting
  if (meetingId) {
    const { data: conflict } = await supabase
      .from('meeting_assignments')
      .select('id')
      .eq('meeting_id', meetingId)
      .eq('member_id', memberId)
      .limit(1)
    if (conflict && conflict.length > 0) {
      throw new Error('This member already has a role in this session.')
    }
  }

  const { data: updated, error } = await supabase
    .from('meeting_assignments')
    .update({
      member_id: memberId,
      speech_title,
      speech_level,
      speech_length,
    })
    .eq('id', assignmentId)
    .is('member_id', null) // Prevents overwriting an already-claimed slot
    .select('id, meeting_id, role_name, meetings(meeting_date)')
    .single()

  if (error || !updated) {
    console.error(error)
    throw new Error('Failed to volunteer')
  }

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
