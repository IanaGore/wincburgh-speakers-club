'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'
import { createServiceClient } from '@/utils/supabase/service'
import { checkAdmin } from '@/utils/supabase/auth-helpers'
import { GENERAL_PATHWAY_CODE, VALID_PATHWAY_CODES } from '@/lib/pathways'
import { sendRoleAssignedNotification } from '@/lib/email'
import {
  extractEvaluatorSlotNumber,
  extractSpeechSlotNumber,
  getRoleResourceSlug,
} from '@/lib/role-picker'
import {
  isSpeechRoleName,
  syncAssignmentToSpeech,
  unlinkSpeechFromAssignment,
} from '@/lib/speech-sync'

export type ActionResult = {
  ok?: boolean
  error?: string
  assignedCount?: number
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  )
}

function revalidateMeetingPaths(meetingId: string) {
  revalidatePath(`/admin/meetings/${meetingId}`)
  revalidatePath(`/admin/meetings/${meetingId}/summary`)
  revalidatePath('/member/dashboard')
  revalidatePath('/member/speeches')
  revalidatePath('/member/profile')
}

export async function updateMeetingDetails(formData: FormData): Promise<ActionResult> {
  await checkAdmin()
  const supabase = await createClient()

  const meetingId = String(formData.get('meeting_id') ?? '').trim()
  const meetingDate = String(formData.get('meeting_date') ?? '').trim()
  const theme = String(formData.get('theme') ?? '').trim()
  const agendaNotes = formData.has('agenda_notes')
    ? String(formData.get('agenda_notes') ?? '').trim()
    : undefined
  const meetingType = formData.has('meeting_type')
    ? String(formData.get('meeting_type') ?? '').trim()
    : undefined

  if (!meetingId) {
    return { error: 'Missing meeting identifier.' }
  }
  if (!isValidIsoDate(meetingDate)) {
    return { error: 'Please enter a valid meeting date.' }
  }
  if (theme.length > 200) {
    return { error: 'Theme must be 200 characters or fewer.' }
  }
  if (agendaNotes !== undefined && agendaNotes.length > 2000) {
    return { error: 'Notes must be 2000 characters or fewer.' }
  }
  if (meetingType !== undefined && meetingType.length > 100) {
    return { error: 'Meeting type must be 100 characters or fewer.' }
  }

  const { data: conflict, error: conflictError } = await supabase
    .from('meetings')
    .select('id')
    .eq('meeting_date', meetingDate)
    .neq('id', meetingId)
    .limit(1)

  if (conflictError) {
    console.error('Meeting date conflict check error:', conflictError)
    return { error: 'Could not verify meeting date. Please try again.' }
  }
  if (conflict && conflict.length > 0) {
    return { error: 'Another meeting is already scheduled on this date.' }
  }

  const updates: Record<string, string | null> = {
    meeting_date: meetingDate,
    theme: theme || null,
  }
  if (agendaNotes !== undefined) {
    updates.agenda_notes = agendaNotes || null
  }
  if (meetingType !== undefined) {
    updates.meeting_type = meetingType || null
  }

  const { error } = await supabase
    .from('meetings')
    .update(updates)
    .eq('id', meetingId)

  if (error) {
    console.error('Update meeting error:', error)
    return { error: 'Failed to update meeting details.' }
  }

  // Keep linked speech dates synced when a meeting moves
  await supabase
    .from('speeches')
    .update({ speech_date: meetingDate, updated_at: new Date().toISOString() })
    .eq('meeting_id', meetingId)
    .not('meeting_assignment_id', 'is', null)

  revalidatePath('/admin/meetings')
  revalidateMeetingPaths(meetingId)
  revalidatePath('/meetings')
  revalidatePath('/')
  revalidatePath('/get-started')
  revalidatePath('/login')

  return { ok: true }
}

export async function updateAssignment(formData: FormData): Promise<ActionResult> {
  await checkAdmin()
  const supabase = await createClient()

  const assignmentId = String(formData.get('assignment_id') ?? '').trim()
  const meetingId = String(formData.get('meeting_id') ?? '').trim()
  const roleName = String(formData.get('role_name') ?? '').trim()
  const rawMemberId = String(formData.get('member_id') ?? '').trim()
  const memberId = rawMemberId || null
  const speechLevel = String(formData.get('speech_level') ?? '').trim()
  const speechTitle = String(formData.get('speech_title') ?? '').trim()
  const speechLength = String(formData.get('speech_length') ?? '').trim()

  if (!assignmentId || !meetingId) {
    return { error: 'Missing role or meeting identifier.' }
  }
  if (!roleName) {
    return { error: 'Role name cannot be empty.' }
  }
  if (roleName.length > 100) {
    return { error: 'Role name must be 100 characters or fewer.' }
  }
  if (speechTitle.length > 200) {
    return { error: 'Speech title must be 200 characters or fewer.' }
  }
  if (speechLength.length > 50) {
    return { error: 'Estimated length must be 50 characters or fewer.' }
  }

  const normalizedLevel = speechLevel.toUpperCase()
  if (
    normalizedLevel &&
    normalizedLevel !== GENERAL_PATHWAY_CODE &&
    !(VALID_PATHWAY_CODES as readonly string[]).includes(normalizedLevel)
  ) {
    return { error: 'Invalid speech level.' }
  }

  const { data: duplicate, error: dupError } = await supabase
    .from('meeting_assignments')
    .select('id')
    .eq('meeting_id', meetingId)
    .eq('role_name', roleName)
    .neq('id', assignmentId)
    .limit(1)

  if (dupError) {
    console.error('Role duplicate check error:', dupError)
    return { error: 'Could not verify role name. Please try again.' }
  }
  if (duplicate && duplicate.length > 0) {
    return { error: `A role named "${roleName}" already exists in this meeting.` }
  }

  const { data: existing } = await supabase
    .from('meeting_assignments')
    .select('member_id')
    .eq('id', assignmentId)
    .eq('meeting_id', meetingId)
    .maybeSingle()

  const keepSpeechDetails = memberId !== null && isSpeechRoleName(roleName)
  const updates: Record<string, string | null> = {
    role_name: roleName,
    member_id: memberId,
    speech_level: keepSpeechDetails ? normalizedLevel || null : null,
    speech_title: keepSpeechDetails ? speechTitle || null : null,
    speech_length: keepSpeechDetails ? speechLength || null : null,
  }
  if (!existing || existing.member_id !== memberId) {
    updates.assignment_source = memberId ? 'admin' : 'volunteer'
  }

  const { error } = await supabase
    .from('meeting_assignments')
    .update(updates)
    .eq('id', assignmentId)
    .eq('meeting_id', meetingId)

  if (error) {
    if ((error as { code?: string }).code === '23505') {
      return { error: `A role named "${roleName}" already exists in this meeting.` }
    }
    console.error('Update assignment error:', error)
    return { error: 'Failed to update role.' }
  }

  if (keepSpeechDetails) {
    await syncAssignmentToSpeech(supabase, {
      assignmentId,
      meetingId,
      roleName,
      memberId,
      speechTitle: updates.speech_title,
      speechLevel: updates.speech_level,
      speechLength: updates.speech_length,
    })
  } else {
    await unlinkSpeechFromAssignment(supabase, assignmentId)
  }

  revalidateMeetingPaths(meetingId)
  return { ok: true }
}

export async function quickAssignMember(
  assignmentId: string,
  meetingId: string,
  memberId: string | null,
): Promise<ActionResult> {
  await checkAdmin()
  const supabase = await createClient()

  const cleanAssignmentId = assignmentId.trim()
  const cleanMeetingId = meetingId.trim()
  const normalizedMemberId = memberId?.trim() || null

  if (!cleanAssignmentId || !cleanMeetingId) {
    return { error: 'Missing role or meeting identifier.' }
  }

  const { data: existing, error: fetchError } = await supabase
    .from('meeting_assignments')
    .select('member_id, role_name')
    .eq('id', cleanAssignmentId)
    .eq('meeting_id', cleanMeetingId)
    .single()

  if (fetchError || !existing) {
    return { error: 'Role not found.' }
  }

  if (existing.member_id === normalizedMemberId) {
    return { ok: true }
  }

  const { error } = await supabase
    .from('meeting_assignments')
    .update({
      member_id: normalizedMemberId,
      speech_title: null,
      speech_level: null,
      speech_length: null,
      assignment_source: normalizedMemberId ? 'admin' : 'volunteer',
    })
    .eq('id', cleanAssignmentId)
    .eq('meeting_id', cleanMeetingId)

  if (error) {
    console.error('Quick assign error:', error)
    return { error: 'Failed to update assigned member.' }
  }

  if (isSpeechRoleName(existing.role_name)) {
    if (normalizedMemberId) {
      await syncAssignmentToSpeech(supabase, {
        assignmentId: cleanAssignmentId,
        meetingId: cleanMeetingId,
        roleName: existing.role_name,
        memberId: normalizedMemberId,
        speechTitle: null,
        speechLevel: null,
        speechLength: null,
      })
    } else {
      await unlinkSpeechFromAssignment(supabase, cleanAssignmentId)
    }
  }

  revalidateMeetingPaths(cleanMeetingId)
  return { ok: true }
}

export async function addCustomRole(formData: FormData): Promise<ActionResult> {
  await checkAdmin()
  const supabase = await createClient()

  const meetingId = String(formData.get('meeting_id') ?? '').trim()
  const roleName = String(formData.get('role_name') ?? '').trim()
  const rawMemberId = String(formData.get('member_id') ?? '').trim()
  const memberId = rawMemberId || null

  if (!meetingId) {
    return { error: 'Missing meeting identifier.' }
  }
  if (!roleName) {
    return { error: 'Role name cannot be empty.' }
  }
  if (roleName.length > 100) {
    return { error: 'Role name must be 100 characters or fewer.' }
  }

  const { data: duplicate, error: dupError } = await supabase
    .from('meeting_assignments')
    .select('id')
    .eq('meeting_id', meetingId)
    .eq('role_name', roleName)
    .limit(1)

  if (dupError) {
    console.error('Add role duplicate check error:', dupError)
    return { error: 'Could not verify role name. Please try again.' }
  }
  if (duplicate && duplicate.length > 0) {
    return { error: `A role named "${roleName}" already exists in this meeting.` }
  }

  const { data: maxRows, error: maxError } = await supabase
    .from('meeting_assignments')
    .select('sort_order')
    .eq('meeting_id', meetingId)
    .order('sort_order', { ascending: false })
    .limit(1)

  if (maxError) {
    console.error('Add role sort_order lookup error:', maxError)
    return { error: 'Could not determine role position. Please try again.' }
  }
  const currentMax =
    typeof maxRows?.[0]?.sort_order === 'number' ? maxRows[0].sort_order : -1
  const nextSortOrder = currentMax + 1

  const { data: inserted, error } = await supabase
    .from('meeting_assignments')
    .insert({
      meeting_id: meetingId,
      role_name: roleName,
      member_id: memberId,
      assignment_source: memberId ? 'admin' : 'volunteer',
      sort_order: nextSortOrder,
    })
    .select('id')
    .single()

  if (error) {
    if ((error as { code?: string }).code === '23505') {
      return { error: `A role named "${roleName}" already exists in this meeting.` }
    }
    console.error('Add role error:', error)
    return { error: 'Failed to add role.' }
  }

  if (memberId && inserted?.id && isSpeechRoleName(roleName)) {
    await syncAssignmentToSpeech(supabase, {
      assignmentId: inserted.id,
      meetingId,
      roleName,
      memberId,
      speechTitle: null,
      speechLevel: null,
      speechLength: null,
    })
  }

  revalidateMeetingPaths(meetingId)
  return { ok: true }
}

export async function deleteRole(assignmentId: string, meetingId: string) {
  await checkAdmin()
  const supabase = await createClient()
  await unlinkSpeechFromAssignment(supabase, assignmentId)
  await supabase
    .from('meeting_assignments')
    .delete()
    .eq('id', assignmentId)
    .eq('meeting_id', meetingId)
  revalidateMeetingPaths(meetingId)
}

export async function deleteRoleFromForm(formData: FormData) {
  const assignmentId = String(formData.get('assignmentId') ?? '')
  const meetingId = String(formData.get('meetingId') ?? '')
  await deleteRole(assignmentId, meetingId)
}

export async function reorderRoles(
  meetingId: string,
  orderedAssignmentIds: string[],
): Promise<ActionResult> {
  await checkAdmin()
  const supabase = await createClient()

  const cleanMeetingId = String(meetingId ?? '').trim()
  if (!cleanMeetingId) {
    return { error: 'Missing meeting identifier.' }
  }

  if (!Array.isArray(orderedAssignmentIds) || orderedAssignmentIds.length === 0) {
    return { error: 'No roles provided to reorder.' }
  }

  const cleanIds = orderedAssignmentIds.map((id) => String(id ?? '').trim())
  if (cleanIds.some((id) => !id)) {
    return { error: 'Invalid role identifier.' }
  }

  const uniqueIds = new Set(cleanIds)
  if (uniqueIds.size !== cleanIds.length) {
    return { error: 'Duplicate role identifiers provided.' }
  }

  const { data: existingRows, error: fetchError } = await supabase
    .from('meeting_assignments')
    .select('id')
    .eq('meeting_id', cleanMeetingId)

  if (fetchError || !existingRows) {
    console.error('Reorder roles fetch error:', fetchError)
    return { error: 'Could not verify existing meeting roles.' }
  }

  const existingIds = new Set(existingRows.map((r) => r.id as string))
  if (
    existingIds.size !== cleanIds.length ||
    cleanIds.some((id) => !existingIds.has(id))
  ) {
    return {
      error:
        'Role list is out of date or contains invalid roles. Please refresh and try again.',
    }
  }

  const results = await Promise.all(
    cleanIds.map((assignmentId, index) =>
      supabase
        .from('meeting_assignments')
        .update({ sort_order: index })
        .eq('id', assignmentId)
        .eq('meeting_id', cleanMeetingId),
    ),
  )

  const failed = results.find((r) => r.error)
  if (failed?.error) {
    console.error('Reorder roles update error:', failed.error)
    return { error: 'Failed to save role order.' }
  }

  revalidateMeetingPaths(cleanMeetingId)
  return { ok: true }
}

export async function confirmRandomAssignments(formData: FormData): Promise<ActionResult> {
  await checkAdmin()
  const supabase = await createClient()

  const meetingId = String(formData.get('meeting_id') ?? '').trim()
  const rawAssignments = String(formData.get('assignments') ?? '').trim()
  const notifyMembers = String(formData.get('notify_members') ?? 'false') === 'true'

  if (!meetingId) {
    return { error: 'Missing meeting identifier.' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawAssignments)
  } catch {
    return { error: 'Invalid role assignments payload.' }
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { error: 'No role assignments selected to confirm.' }
  }

  const items: Array<{ assignment_id: string; member_id: string }> = []
  const seenAssignmentIds = new Set<string>()
  const seenMemberIds = new Set<string>()

  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') {
      return { error: 'Invalid assignment entry.' }
    }
    const assignmentId = String(
      (entry as { assignment_id?: unknown }).assignment_id ?? '',
    ).trim()
    const memberId = String((entry as { member_id?: unknown }).member_id ?? '').trim()
    if (!assignmentId || !memberId) continue
    if (seenAssignmentIds.has(assignmentId)) {
      return { error: 'Duplicate role slot detected in draw payload.' }
    }
    if (seenMemberIds.has(memberId)) {
      return { error: 'A member cannot be assigned to more than one role in the same session.' }
    }
    seenAssignmentIds.add(assignmentId)
    seenMemberIds.add(memberId)
    items.push({ assignment_id: assignmentId, member_id: memberId })
  }

  if (items.length === 0) {
    return { error: 'No role assignments selected to confirm.' }
  }

  const [{ data: meeting, error: meetingError }, { data: allAssignments, error: listError }] =
    await Promise.all([
      supabase.from('meetings').select('id, meeting_date').eq('id', meetingId).single(),
      supabase
        .from('meeting_assignments')
        .select('id, role_name, member_id')
        .eq('meeting_id', meetingId),
    ])

  if (meetingError || !meeting) {
    return { error: 'Meeting not found.' }
  }
  if (listError || !allAssignments) {
    return { error: 'Could not load meeting roles.' }
  }

  const assignmentById = new Map(allAssignments.map((a) => [a.id, a]))
  const alreadyAssignedMembers = new Set(
    allAssignments.map((a) => a.member_id).filter((mid): mid is string => Boolean(mid)),
  )
  const speechSpeakerByNumber = new Map<number, string>()
  for (const a of allAssignments) {
    if (!a.member_id) continue
    const speechNum = extractSpeechSlotNumber(a.role_name)
    if (speechNum !== null) speechSpeakerByNumber.set(speechNum, a.member_id)
  }

  for (const item of items) {
    const slot = assignmentById.get(item.assignment_id)
    if (!slot) {
      return { error: 'One or more role slots do not belong to this meeting.' }
    }
    if (isSpeechRoleName(slot.role_name)) {
      return { error: `Cannot randomly assign speech slot "${slot.role_name}".` }
    }
    if (slot.member_id !== null) {
      return {
        error: `Role "${slot.role_name}" has already been filled. Refresh and draw again.`,
      }
    }
    if (alreadyAssignedMembers.has(item.member_id)) {
      return {
        error: 'One or more selected members already hold a role in this session.',
      }
    }
    const evalNum = extractEvaluatorSlotNumber(slot.role_name)
    if (evalNum !== null && speechSpeakerByNumber.get(evalNum) === item.member_id) {
      return {
        error: `A speaker cannot be assigned to evaluate their own speech (${slot.role_name}).`,
      }
    }
  }

  const memberIds = items.map((i) => i.member_id)
  const { data: profiles, error: profilesError } = await supabase
    .from('profiles')
    .select('id, full_name, is_active')
    .in('id', memberIds)

  if (profilesError || !profiles) {
    return { error: 'Could not verify selected members.' }
  }

  const activeProfileById = new Map(
    profiles.filter((p) => p.is_active !== false).map((p) => [p.id, p]),
  )
  for (const item of items) {
    if (!activeProfileById.has(item.member_id)) {
      return { error: 'One or more selected members are inactive or missing.' }
    }
  }

  let assignedCount = 0
  const assignedItems: Array<{ assignment_id: string; member_id: string; role_name: string }> = []

  for (const item of items) {
    const slot = assignmentById.get(item.assignment_id)!
    const { data: updated, error: updateError } = await supabase
      .from('meeting_assignments')
      .update({ member_id: item.member_id, assignment_source: 'random' })
      .eq('id', item.assignment_id)
      .eq('meeting_id', meetingId)
      .is('member_id', null)
      .select('id')
      .maybeSingle()

    if (updateError) {
      console.error('Random role assignment update error:', updateError)
      return {
        error: `Failed to assign "${slot.role_name}". Please refresh and try again.`,
      }
    }
    if (!updated) {
      return {
        error: `Role "${slot.role_name}" was claimed by someone else. Please refresh and try again.`,
      }
    }
    assignedCount += 1
    assignedItems.push({
      assignment_id: item.assignment_id,
      member_id: item.member_id,
      role_name: slot.role_name,
    })
  }

  // Clear unavailability marks for anyone who ended up assigned (e.g. admin manual override)
  await supabase
    .from('meeting_unavailability')
    .delete()
    .eq('meeting_id', meetingId)
    .in(
      'member_id',
      assignedItems.map((i) => i.member_id),
    )

  if (notifyMembers && assignedItems.length > 0) {
    try {
      const serviceClient = createServiceClient()
      const { data: contactRows } = await serviceClient
        .from('profiles')
        .select('id, full_name, contact_email')
        .in(
          'id',
          assignedItems.map((i) => i.member_id),
        )

      const contactById = new Map(
        (contactRows ?? []).map((r) => [r.id as string, r]),
      )

      await Promise.allSettled(
        assignedItems.map(async (item) => {
          const contact = contactById.get(item.member_id)
          let email = contact?.contact_email?.trim() || ''
          if (!email) {
            const { data: authData } = await serviceClient.auth.admin.getUserById(item.member_id)
            email = authData?.user?.email?.trim() || ''
          }
          if (!email) return
          const memberName =
            contact?.full_name?.trim() ||
            activeProfileById.get(item.member_id)?.full_name?.trim() ||
            'Member'
          await sendRoleAssignedNotification({
            to: email,
            memberName,
            roleName: item.role_name,
            meetingDate: meeting.meeting_date,
            resourceSlug: getRoleResourceSlug(item.role_name),
          })
        }),
      )
    } catch (notifyErr) {
      console.error('Role assignment notification error:', notifyErr)
    }
  }

  revalidateMeetingPaths(meetingId)
  return { ok: true, assignedCount }
}
