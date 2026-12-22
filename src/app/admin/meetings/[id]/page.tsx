import { createClient } from '@/utils/supabase/server'
import Link from 'next/link'
import CopyAgendaButton from './CopyAgendaButton'
import AssignmentRow, {
  type MeetingAssignmentItem,
  type MemberOption,
} from './AssignmentRow'
import MeetingDetailsCard from './MeetingDetailsCard'
import AddRoleForm from './AddRoleForm'
import RolePickerModal from './RolePickerModal'
import { groupAssignments } from '@/lib/assignments'
import {
  DEFAULT_ROLE_PICKER_CONFIG,
  type AssignmentSource,
  type HistoricalMeeting,
  type PickerMember,
} from '@/lib/role-picker'
import './meeting-manage.css'

type AssignmentRecord = MeetingAssignmentItem & {
  created_at?: string | null
  assignment_source?: AssignmentSource | null
}

function getOtherAssignmentsByMember(
  assignments: AssignmentRecord[],
  excludeAssignmentId?: string,
): Record<string, string[]> {
  const map: Record<string, string[]> = {}
  for (const a of assignments) {
    if (!a.member_id || a.id === excludeAssignmentId) continue
    if (!map[a.member_id]) {
      map[a.member_id] = []
    }
    map[a.member_id].push(a.role_name)
  }
  return map
}

export default async function ManageMeetingPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const supabase = await createClient()
  const { id } = await params

  const [
    { data: meeting },
    { data: linkedSpeeches },
    { data: profileRows },
    { data: deliveredSpeechRows },
    { data: unavailableRows },
    { data: pickerSettings },
  ] = await Promise.all([
    supabase
      .from('meetings')
      .select('*, meeting_assignments(*, profiles(full_name))')
      .eq('id', id)
      .single(),
    supabase
      .from('speeches')
      .select('meeting_assignment_id, chair_intro')
      .eq('meeting_id', id)
      .not('meeting_assignment_id', 'is', null),
    supabase
      .from('profiles')
      .select('id, full_name, is_active, club_roles')
      .order('full_name'),
    supabase
      .from('speeches')
      .select('member_id')
      .neq('status', 'planned'),
    supabase
      .from('meeting_unavailability')
      .select('member_id')
      .eq('meeting_id', id),
    supabase
      .from('site_settings')
      .select(
        'role_picker_volunteer_immunity_sessions, role_picker_random_cooldown_sessions, role_picker_newcomer_min_speeches',
      )
      .eq('id', 1)
      .maybeSingle(),
  ])

  if (!meeting) return <div>Meeting not found</div>

  const { data: pastMeetingRows } = await supabase
    .from('meetings')
    .select('id, meeting_date, meeting_assignments(member_id, role_name, assignment_source)')
    .lt('meeting_date', meeting.meeting_date)
    .order('meeting_date', { ascending: false })
    .limit(15)

  const speechCountByMember = new Map<string, number>()
  for (const row of deliveredSpeechRows ?? []) {
    if (!row.member_id) continue
    speechCountByMember.set(
      row.member_id,
      (speechCountByMember.get(row.member_id) ?? 0) + 1,
    )
  }

  const pickerMembers: PickerMember[] = (profileRows ?? []).map((p) => ({
    id: p.id as string,
    full_name: (p.full_name as string | null) ?? null,
    is_active: p.is_active as boolean | null,
    club_roles: (p.club_roles as string[] | null) ?? null,
    delivered_speeches_count: speechCountByMember.get(p.id as string) ?? 0,
  }))

  const pastMeetings: HistoricalMeeting[] = (pastMeetingRows ?? []).map((m) => ({
    id: m.id as string,
    meeting_date: m.meeting_date as string,
    assignments: Array.isArray(m.meeting_assignments)
      ? m.meeting_assignments.map((a) => ({
          member_id: (a.member_id as string | null) ?? null,
          role_name: a.role_name as string,
          assignment_source: (a.assignment_source as AssignmentSource | null) ?? 'volunteer',
        }))
      : [],
  }))

  const initialUnavailableIds = (unavailableRows ?? []).map((r) => r.member_id as string)

  const defaultPickerConfig = {
    volunteerImmunitySessions:
      pickerSettings?.role_picker_volunteer_immunity_sessions ??
      DEFAULT_ROLE_PICKER_CONFIG.volunteerImmunitySessions,
    randomCooldownSessions:
      pickerSettings?.role_picker_random_cooldown_sessions ??
      DEFAULT_ROLE_PICKER_CONFIG.randomCooldownSessions,
    newcomerMinSpeeches:
      pickerSettings?.role_picker_newcomer_min_speeches ??
      DEFAULT_ROLE_PICKER_CONFIG.newcomerMinSpeeches,
  }

  const introByAssignment = new Map<string, string | null>(
    (linkedSpeeches ?? []).map(s => [s.meeting_assignment_id as string, s.chair_intro]),
  )
  const meetingForCopy = {
    ...meeting,
    meeting_assignments: (meeting.meeting_assignments ?? []).map((a: AssignmentRecord) => ({
      ...a,
      chair_intro: introByAssignment.get(a.id) ?? null,
    })),
  }

  let members: MemberOption[] = []
  const { data: rpcData, error: rpcError } = await supabase.rpc('get_member_directory')
  if (!rpcError && rpcData) {
    members = rpcData as MemberOption[]
  } else {
    const { data: fallback } = await supabase
      .from('profiles')
      .select('id, full_name')
      .not('full_name', 'is', null)
      .order('full_name')
    members = (fallback ?? []) as MemberOption[]
  }

  const rawAssignments = (meeting.meeting_assignments ?? []) as AssignmentRecord[]
  const sortedAssignments = rawAssignments.toSorted(
    (a, b) =>
      (a.created_at ?? '').localeCompare(b.created_at ?? '') ||
      a.id.localeCompare(b.id),
  )

  const { pairs, unpaired, others } = groupAssignments(sortedAssignments)
  const allAssignedByMember = getOtherAssignmentsByMember(sortedAssignments)

  const hasAgendaNotes = 'agenda_notes' in meeting
  const hasMeetingType = 'meeting_type' in meeting
  const agendaNotes = hasAgendaNotes
    ? ((meeting as { agenda_notes?: string | null }).agenda_notes ?? '')
    : ''
  const meetingType = hasMeetingType
    ? ((meeting as { meeting_type?: string | null }).meeting_type ?? '')
    : ''

  return (
    <div className="meeting-manage">
      <div className="meeting-manage__header">
        <div>
          <Link href="/admin/meetings" className="meeting-manage__back">
            ← Sessions
          </Link>
          <h1 className="meeting-manage__title">
            {new Date(meeting.meeting_date).toLocaleDateString('en-GB', {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </h1>
          {(meeting.theme || agendaNotes) && (
            <p className="meeting-manage__subtitle">
              {meeting.theme ? `Theme: ${meeting.theme}` : ''}
              {meeting.theme && agendaNotes ? ' · ' : ''}
              {agendaNotes}
            </p>
          )}
        </div>
        <Link href={`/admin/meetings/${id}/summary`} className="wsc-btn wsc-btn-ghost">
          Summary / Notes →
        </Link>
      </div>

      <div className="meeting-manage__grid">
        {/* Roles List */}
        <div className="wsc-card meeting-manage__roles-card">
          <div className="meeting-manage__card-header">
            <h2 className="meeting-manage__card-title">Roles</h2>
            <div className="rp-header-actions">
              <RolePickerModal
                meetingId={meeting.id}
                meetingDate={meeting.meeting_date}
                targetAssignments={sortedAssignments.map((a) => ({
                  id: a.id,
                  role_name: a.role_name,
                  member_id: a.member_id,
                }))}
                members={pickerMembers}
                pastMeetings={pastMeetings}
                initialUnavailableIds={initialUnavailableIds}
                defaultConfig={defaultPickerConfig}
              />
              <CopyAgendaButton meeting={meetingForCopy} />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {others.map((a) => (
              <AssignmentRow
                key={a.id}
                assignment={a}
                meetingId={id}
                members={members}
                otherAssignmentsByMember={getOtherAssignmentsByMember(sortedAssignments, a.id)}
              />
            ))}

            {pairs.map(({ speech, evaluator }) => (
              <div key={speech.id} className="meeting-role-pair">
                <AssignmentRow
                  assignment={speech}
                  meetingId={id}
                  members={members}
                  otherAssignmentsByMember={getOtherAssignmentsByMember(
                    sortedAssignments,
                    speech.id,
                  )}
                />
                {evaluator && (
                  <div className="meeting-role-pair__evaluator">
                    <AssignmentRow
                      assignment={evaluator}
                      meetingId={id}
                      members={members}
                      otherAssignmentsByMember={getOtherAssignmentsByMember(
                        sortedAssignments,
                        evaluator.id,
                      )}
                    />
                  </div>
                )}
              </div>
            ))}

            {unpaired.map((a) => (
              <AssignmentRow
                key={a.id}
                assignment={a}
                meetingId={id}
                members={members}
                otherAssignmentsByMember={getOtherAssignmentsByMember(sortedAssignments, a.id)}
              />
            ))}

            {sortedAssignments.length === 0 && (
              <p style={{ color: 'var(--ink-3)' }}>No roles assigned. Add some on the right.</p>
            )}
          </div>
        </div>

        {/* Sidebar: Meeting Details + Add Custom Role */}
        <div className="meeting-manage__sidebar">
          <MeetingDetailsCard
            meetingId={meeting.id}
            initialDate={meeting.meeting_date}
            initialTheme={meeting.theme ?? ''}
            initialAgendaNotes={agendaNotes}
            hasAgendaNotes={hasAgendaNotes}
            initialMeetingType={meetingType}
            hasMeetingType={hasMeetingType}
          />

          <AddRoleForm
            meetingId={meeting.id}
            members={members}
            assignedRolesByMember={allAssignedByMember}
          />
        </div>
      </div>
    </div>
  )
}
