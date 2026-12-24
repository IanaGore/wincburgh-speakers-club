import { createClient } from '@/utils/supabase/server'
import {
  aggregateUsageReport,
  getTimeframeWindow,
  parseUsageAudience,
  parseUsageTimeframe,
  type ClubActivityCounts,
} from '@/lib/usage/aggregate'
import type { UsageDailyStatRow } from '@/lib/usage/schema'
import UsageDashboardClient from './UsageDashboardClient'
import './usage.css'

export const metadata = { title: 'Usage | Admin' }
export const dynamic = 'force-dynamic'

const EMPTY_ACTIVITY: ClubActivityCounts = {
  rolesClaimed: 0,
  speechesLogged: 0,
  evaluationsSubmitted: 0,
  audienceNotesSubmitted: 0,
  enquiries: 0,
  signups: 0,
}

async function fetchClubActivity(
  supabase: Awaited<ReturnType<typeof createClient>>,
  startDay: string | null,
  endDay: string,
): Promise<ClubActivityCounts> {
  const startIso = startDay ? `${startDay}T00:00:00.000Z` : null
  const endIso = `${endDay}T23:59:59.999Z`

  let meetingsQuery = supabase
    .from('meetings')
    .select('id, meeting_assignments(member_id)')
    .lte('meeting_date', endDay)
  if (startDay) meetingsQuery = meetingsQuery.gte('meeting_date', startDay)

  let speechesQuery = supabase
    .from('speeches')
    .select('id', { count: 'exact', head: true })
    .lte('created_at', endIso)
  if (startIso) speechesQuery = speechesQuery.gte('created_at', startIso)

  let evaluationsQuery = supabase
    .from('speech_evaluations')
    .select('speech_id', { count: 'exact', head: true })
    .lte('evaluated_at', endIso)
  if (startIso) evaluationsQuery = evaluationsQuery.gte('evaluated_at', startIso)

  let audienceNotesQuery = supabase
    .from('speech_audience_notes')
    .select('id', { count: 'exact', head: true })
    .lte('created_at', endIso)
  if (startIso) audienceNotesQuery = audienceNotesQuery.gte('created_at', startIso)

  let enquiriesQuery = supabase
    .from('contact_messages')
    .select('id', { count: 'exact', head: true })
    .neq('status', 'spam')
    .lte('created_at', endIso)
  if (startIso) enquiriesQuery = enquiriesQuery.gte('created_at', startIso)

  let signupsQuery = supabase
    .from('signups')
    .select('id', { count: 'exact', head: true })
    .lte('created_at', endIso)
  if (startIso) signupsQuery = signupsQuery.gte('created_at', startIso)

  const [meetingsRes, speechesRes, evalsRes, notesRes, enquiriesRes, signupsRes] =
    await Promise.all([
      meetingsQuery,
      speechesQuery,
      evaluationsQuery,
      audienceNotesQuery,
      enquiriesQuery,
      signupsQuery,
    ])

  let rolesClaimed = 0
  for (const meeting of meetingsRes.data ?? []) {
    const assignments = Array.isArray(meeting.meeting_assignments)
      ? meeting.meeting_assignments
      : []
    for (const a of assignments) {
      if (a && a.member_id) rolesClaimed += 1
    }
  }

  return {
    rolesClaimed,
    speechesLogged: speechesRes.count ?? 0,
    evaluationsSubmitted: evalsRes.count ?? 0,
    audienceNotesSubmitted: notesRes.count ?? 0,
    enquiries: enquiriesRes.count ?? 0,
    signups: signupsRes.count ?? 0,
  }
}

export default async function AdminUsagePage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; role?: string }>
}) {
  const { range, role } = await searchParams
  const timeframe = parseUsageTimeframe(range)
  const audience = parseUsageAudience(role)
  const nowUtc = new Date()
  const window = getTimeframeWindow(timeframe, nowUtc)
  const supabase = await createClient()

  let rows: UsageDailyStatRow[] = []
  let earliestDay: string | null = null
  let tableUnavailable = false

  const queryStart = window.prevStartDay ?? window.startDay
  let statsQuery = supabase
    .from('usage_daily_stats')
    .select('day, scope, actor_role, event_type, dimension_key, dimension_value, count')
    .lte('day', window.endDay)
  if (queryStart) {
    statsQuery = statsQuery.gte('day', queryStart)
  }

  const [earliestRes, statsRes, clubActivity, clubActivityPrev] = await Promise.all([
    supabase
      .from('usage_daily_stats')
      .select('day')
      .order('day', { ascending: true })
      .limit(1),
    statsQuery,
    fetchClubActivity(supabase, window.startDay, window.endDay).catch(() => EMPTY_ACTIVITY),
    window.prevStartDay && window.prevEndDay
      ? fetchClubActivity(supabase, window.prevStartDay, window.prevEndDay).catch(
          () => EMPTY_ACTIVITY,
        )
      : Promise.resolve(null),
  ])

  if (earliestRes.error || statsRes.error) {
    tableUnavailable = true
  } else {
    earliestDay = earliestRes.data?.[0]?.day ?? null
    rows = (statsRes.data ?? []) as UsageDailyStatRow[]
  }

  const report = aggregateUsageReport({
    rows,
    earliestDay,
    clubActivity,
    clubActivityPrev,
    timeframe,
    audience,
    nowUtc,
  })

  return <UsageDashboardClient report={report} tableUnavailable={tableUnavailable} />
}
