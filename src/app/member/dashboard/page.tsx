import { createClient } from '@/utils/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { volunteerForRole } from './actions'
import VolunteerForm from './VolunteerForm'
import EditSpeechForm from './EditSpeechForm'
import DropRoleButton from './DropRoleButton'
import DashboardGreeting from './DashboardGreeting'
import { groupAssignments } from '@/lib/assignments'
import { computePathwaySummary, computeTrackProgress } from '@/lib/pathways'
import { extractMeetingDate, isSpeechRoleName } from '@/lib/speech-sync'
import './dashboard.css'

type Member = { id: string; full_name: string }

function extractEvaluatorName(rel: unknown): string | null {
  if (!rel) return null
  if (Array.isArray(rel)) {
    return (rel[0] as { full_name?: string | null } | undefined)?.full_name ?? null
  }
  if (typeof rel === 'object') {
    return (rel as { full_name?: string | null }).full_name ?? null
  }
  return null
}

function RoleRow({
  assignment,
  userId,
  members,
  meetingId,
  dark = false,
}: {
  assignment: any
  userId: string
  members: Member[]
  meetingId: string
  dark?: boolean
}) {
  const isMe         = assignment.member_id === userId
  const isOpen       = !assignment.member_id
  const isSpeech     = assignment.role_name.startsWith('Speech') || assignment.role_name.startsWith('Speaker')
  const assigneeName = assignment.profiles?.full_name ?? 'Member'

  const badgeVariant = isOpen ? 'open' : isMe ? 'you' : 'filled'
  const badgeLabel   = isOpen ? '?' : isMe ? 'YOU' : assigneeName.slice(0, 2).toUpperCase()

  return (
    <div className="dash-role">
      <span className={`dash-role__badge dash-role__badge--${badgeVariant}`}>{badgeLabel}</span>
      <span className="dash-role__name">
        {assignment.role_name}
        {isSpeech && assignment.speech_title && (
          <span className="dash-role__speech-detail">
            {' '}&mdash;{' '}
            {assignment.speech_level && (
              <span className="dash-role__speech-level">[{assignment.speech_level}]</span>
            )}
            {assignment.speech_title}
          </span>
        )}
      </span>
      <div className="dash-role__actions">
        {isOpen ? (
          <VolunteerForm
            assignment={assignment}
            actionFn={volunteerForRole}
            members={members}
            meetingId={meetingId}
            dark={dark}
          />
        ) : isMe ? (
          isSpeech ? (
            <EditSpeechForm assignment={assignment} dark={dark} />
          ) : (
            <>
              <span className="dash-role__status">You</span>
              <DropRoleButton assignmentId={assignment.id} meetingId={meetingId} />
            </>
          )
        ) : (
          <Link
            href={`/member/profile/${assignment.member_id}`}
            className="dash-role__status"
            style={{ textDecoration: 'none' }}
          >
            {assigneeName}
          </Link>
        )}
      </div>
    </div>
  )
}

export default async function MemberDashboard() {
  const supabase = await createClient()

  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) redirect('/login')

  const todayIso = new Date().toISOString().split('T')[0]

  const [
    profileRes,
    meetingsRes,
    mySpeechesRes,
    manualProgressRes,
    myAssignmentsRes,
    evaluatedManualRes,
    directoryRes,
  ] = await Promise.all([
    supabase.from('profiles').select('full_name').eq('id', user.id).single(),
    supabase
      .from('meetings')
      .select(`
        id, meeting_date, theme,
        meeting_assignments (
          id, role_name, member_id, speech_title, speech_level, speech_length,
          profiles ( full_name )
        )
      `)
      .gte('meeting_date', todayIso)
      .order('meeting_date', { ascending: true })
      .limit(3),
    supabase
      .from('speeches')
      .select(`
        id, title, pathway, speech_date, status, evaluation_outcome,
        applied_purpose, applied_objective, applied_audience_confirmed,
        evaluated_at,
        evaluator:profiles!speeches_evaluator_id_fkey(full_name),
        speech_evaluations(strengths, improvements, additional_notes, evaluated_at, speaker_seen_at),
        speech_audience_notes(id, speaker_seen_at)
      `)
      .eq('member_id', user.id)
      .order('speech_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('speech_pathway_progress')
      .select('pathway_code, completed, completed_at, speech_title')
      .eq('member_id', user.id),
    supabase
      .from('meeting_assignments')
      .select('id, role_name, meetings(meeting_date)')
      .eq('member_id', user.id),
    supabase
      .from('speeches')
      .select('id', { count: 'exact', head: true })
      .eq('evaluator_id', user.id)
      .is('meeting_assignment_id', null)
      .not('evaluated_at', 'is', null),
    supabase.rpc('get_member_directory'),
  ])

  const profile = profileRes.data
  const meetings = meetingsRes.data

  const mySpeeches = mySpeechesRes.data ?? []
  const deliveredSpeeches = mySpeeches.filter(
    s =>
      s.status !== 'planned' &&
      (!s.speech_date || s.speech_date <= todayIso || Boolean(s.evaluated_at)),
  )
  const speechCount = deliveredSpeeches.length

  const pastOrTodayAssignments = (myAssignmentsRes.data ?? []).filter(a => {
    const date = extractMeetingDate(a.meetings)
    return Boolean(date && date <= todayIso)
  })
  const sessionEvalCount = pastOrTodayAssignments.filter(a =>
    a.role_name.startsWith('Evaluator'),
  ).length
  const evalCount = sessionEvalCount + (evaluatedManualRes.count ?? 0)
  const roleCount = pastOrTodayAssignments.filter(
    a => !isSpeechRoleName(a.role_name) && !a.role_name.startsWith('Evaluator'),
  ).length

  const pathwaySummary = computePathwaySummary(
    mySpeeches,
    manualProgressRes.data ?? [],
    todayIso,
  )
  const trackProgress = computeTrackProgress(pathwaySummary)
  const activeTierDone = trackProgress.activeDone
  const activeTierRequired = trackProgress.activeRequired
  const activeTierLabel = trackProgress.allComplete
    ? 'All 4 ASC pathways completed!'
    : `${trackProgress.activeTierLabel}: ${trackProgress.activeDone}/${trackProgress.activeRequired}`

  function extractEval(rel: unknown): {
    strengths?: string | null
    improvements?: string | null
    additional_notes?: string | null
    speaker_seen_at?: string | null
  } | null {
    if (!rel) return null
    if (Array.isArray(rel)) return (rel[0] as any) ?? null
    if (typeof rel === 'object') return rel as any
    return null
  }

  let unreadFeedbackCount = 0
  for (const s of mySpeeches) {
    const ev = extractEval(s.speech_evaluations)
    if (ev && !ev.speaker_seen_at) unreadFeedbackCount += 1
    const notes = Array.isArray(s.speech_audience_notes) ? s.speech_audience_notes : []
    unreadFeedbackCount += notes.filter((n: { speaker_seen_at?: string | null }) => !n.speaker_seen_at).length
  }

  const latestEvaluated = mySpeeches.find(s => {
    const ev = extractEval(s.speech_evaluations)
    return Boolean(ev?.strengths?.trim() || ev?.additional_notes?.trim() || ev?.improvements?.trim())
  })
  const latestEval = latestEvaluated ? extractEval(latestEvaluated.speech_evaluations) : null
  const latestQuoteRaw =
    latestEval?.strengths?.trim() ||
    latestEval?.additional_notes?.trim() ||
    latestEval?.improvements?.trim() ||
    ''
  const latestQuote =
    latestQuoteRaw.length > 180 ? `${latestQuoteRaw.slice(0, 177)}…` : latestQuoteRaw
  const latestEvaluatorName = latestEvaluated
    ? extractEvaluatorName(latestEvaluated.evaluator) || 'Evaluator'
    : null

  let members: Member[] = []
  if (!directoryRes.error && directoryRes.data) {
    members = directoryRes.data
  } else {
    const { data: fallback } = await supabase
      .from('profiles')
      .select('id, full_name')
      .not('full_name', 'is', null)
      .order('full_name')
    members = fallback ?? []
  }

  const [nextMeeting, ...otherMeetings] = meetings ?? []

  const nextAssignments = nextMeeting?.meeting_assignments ?? []
  const { pairs, unpaired, others } = groupAssignments(nextAssignments)
  const allNextRoles = [...others, ...pairs.flatMap(p => [p.speech, p.evaluator].filter(Boolean)), ...unpaired]
  const filledNext = nextAssignments.filter((a: any) => a.member_id).length
  const totalNext  = nextAssignments.length

  const firstName = profile?.full_name?.split(' ')[0] ?? 'there'

  return (
    <main id="main-content" className="dashboard-page">
      {/* Greeting */}
      <DashboardGreeting firstName={firstName} />

      <div className="dashboard-grid">
        {/* Main column */}
        <div className="dashboard-main">
          {/* Next meeting dark card */}
          {nextMeeting ? (
            <div className="dash-next">
              <div className="dash-next-header">
                <span className="wsc-eyebrow dash-eyebrow-ice">Next session</span>
                <div className="dash-next-meta">
                  <h2 className="dash-next-title">
                    {new Date(nextMeeting.meeting_date).toLocaleDateString('en-GB', {
                      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
                    })}
                  </h2>
                  <span className="dash-fill-badge">{filledNext}/{totalNext} filled</span>
                </div>
                {nextMeeting.theme && (
                  <p className="dash-next-theme">Theme: {nextMeeting.theme}</p>
                )}
              </div>

              <div className="dash-roles">
                {allNextRoles.map((a: any) => (
                  <RoleRow
                    key={a.id}
                    assignment={a}
                    userId={user.id}
                    members={members}
                    meetingId={nextMeeting.id}
                    dark
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="dash-empty">No upcoming sessions scheduled yet. Check back soon.</div>
          )}

          {/* Additional upcoming meetings */}
          {otherMeetings.length > 0 && (
            <div className="dash-meeting-list">
              {otherMeetings.map((meeting: any) => {
                const filled = meeting.meeting_assignments?.filter((a: any) => a.member_id).length ?? 0
                const total  = meeting.meeting_assignments?.length ?? 0
                const { pairs: mPairs, unpaired: mUnpaired, others: mOthers } = groupAssignments(meeting.meeting_assignments ?? [])
                const allRoles = [...mOthers, ...mPairs.flatMap((p: any) => [p.speech, p.evaluator].filter(Boolean)), ...mUnpaired]
                return (
                  <div key={meeting.id} className="dash-meeting-item">
                    <div className="dash-meeting-item-header">
                      <span className="dash-meeting-item-date">
                        {new Date(meeting.meeting_date).toLocaleDateString('en-GB', {
                          weekday: 'long', day: 'numeric', month: 'long'
                        })}
                      </span>
                      <span className="dash-fill-badge" style={{ border: '1px solid var(--rule)', background: 'var(--paper-2)', color: 'var(--ink-3)' }}>
                        {filled}/{total}
                      </span>
                    </div>
                    {meeting.theme && (
                      <p className="dash-meeting-item-theme">Theme: {meeting.theme}</p>
                    )}
                    <div className="dash-meeting-item-roles">
                      {allRoles.map((a: any) => (
                        <RoleRow
                          key={a.id}
                          assignment={a}
                          userId={user.id}
                          members={members}
                          meetingId={meeting.id}
                        />
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Sidebar */}
        <aside className="dashboard-sidebar">
          {/* Speech stats card */}
          <div className="dash-sidebar-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <span className="wsc-eyebrow">My Progress</span>
              <Link href="/member/speeches" style={{ fontSize: 12, color: 'var(--clay-deep)', fontWeight: 600 }}>
                Open Tracker →
              </Link>
            </div>
            <div className="dash-stats" style={{ marginTop: 16 }}>
              <div className="dash-stat">
                <span className="dash-stat__num">{speechCount}</span>
                <span className="dash-stat__label">Speeches</span>
              </div>
              <div className="dash-stat">
                <span className="dash-stat__num">{evalCount}</span>
                <span className="dash-stat__label">Evals</span>
              </div>
              <div className="dash-stat">
                <span className="dash-stat__num">{roleCount}</span>
                <span className="dash-stat__label">Roles</span>
              </div>
            </div>
            <div className="dash-progress-bar" style={{ marginTop: 20 }}>
              {[...Array(activeTierRequired)].map((_, i) => (
                <div
                  key={i}
                  className={`dash-progress-seg${i < activeTierDone ? ' dash-progress-seg--done' : i === activeTierDone ? ' dash-progress-seg--current' : ''}`}
                />
              ))}
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-3)', fontFamily: 'var(--mono)' }}>
              {activeTierLabel}
            </p>
            {unreadFeedbackCount > 0 && (
              <div style={{ marginTop: 14 }}>
                <Link
                  href="/member/speeches?tab=speeches"
                  className="wsc-tag wsc-tag-clay"
                  style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', minHeight: 36, padding: '0 12px' }}
                >
                  {unreadFeedbackCount} new feedback {unreadFeedbackCount === 1 ? 'item' : 'items'} →
                </Link>
              </div>
            )}
          </div>

          {/* Latest Feedback card */}
          <div className="dash-sidebar-card">
            <span className="wsc-eyebrow">Latest Feedback</span>
            <div className="dash-feedback" style={{ marginTop: 16 }}>
              {latestEvaluated ? (
                <>
                  <blockquote>&ldquo;{latestQuote}&rdquo;</blockquote>
                  <cite>
                    — {latestEvaluatorName} on &ldquo;{latestEvaluated.title}&rdquo;
                  </cite>
                  <div style={{ marginTop: 10 }}>
                    <Link href="/member/speeches?tab=speeches" style={{ fontSize: 12, color: 'var(--clay-deep)', fontWeight: 600 }}>
                      View full evaluation →
                    </Link>
                  </div>
                </>
              ) : (
                <>
                  <blockquote>
                    &ldquo;No written feedback yet — evaluator notes will appear here after your next
                    evaluated speech.&rdquo;
                  </blockquote>
                  <cite>— Speech Tracker</cite>
                </>
              )}
            </div>
          </div>
        </aside>
      </div>
    </main>
  )
}
