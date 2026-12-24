import { describe, expect, it } from 'vitest'
import {
  aggregateUsageReport,
  buildUsageCsv,
  computeDelta,
  escapeCsvCell,
  getTimeframeWindow,
} from '../aggregate'
import type { UsageDailyStatRow } from '../schema'

const NOW = new Date('2026-12-24T12:00:00.000Z')

const SAMPLE_ROWS: UsageDailyStatRow[] = [
  // Current 7d window (2026-12-18 .. 2026-12-24)
  { day: '2026-12-24', scope: 'portal', actor_role: 'member', event_type: 'portal_visit', dimension_key: '', dimension_value: '', count: 10 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'member', event_type: 'portal_visit', dimension_key: 'surface', dimension_value: 'installed_app', count: 6 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'member', event_type: 'portal_visit', dimension_key: 'surface', dimension_value: 'desktop_web', count: 4 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'member', event_type: 'portal_visit', dimension_key: 'os', dimension_value: 'ios', count: 5 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'member', event_type: 'login_success', dimension_key: '', dimension_value: '', count: 4 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'member', event_type: 'app_installed', dimension_key: '', dimension_value: '', count: 3 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'member', event_type: 'app_installed', dimension_key: 'os', dimension_value: 'ios', count: 2 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'member', event_type: 'app_installed', dimension_key: 'os', dimension_value: 'android', count: 1 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'admin', event_type: 'portal_visit', dimension_key: '', dimension_value: '', count: 20 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'admin', event_type: 'login_success', dimension_key: '', dimension_value: '', count: 7 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'public', event_type: 'login_failed', dimension_key: '', dimension_value: '', count: 2 },
  { day: '2026-12-24', scope: 'portal', actor_role: 'public', event_type: 'password_reset_requested', dimension_key: '', dimension_value: '', count: 1 },
  { day: '2026-12-24', scope: 'public', actor_role: 'public', event_type: 'public_visit', dimension_key: '', dimension_value: '', count: 15 },
  { day: '2026-12-24', scope: 'public', actor_role: 'public', event_type: 'public_visit', dimension_key: 'referrer', dimension_value: 'search', count: 9 },
  { day: '2026-12-24', scope: 'public', actor_role: 'public', event_type: 'public_page_view', dimension_key: 'page', dimension_value: 'home', count: 12 },
  { day: '2026-12-24', scope: 'public', actor_role: 'public', event_type: 'public_page_view', dimension_key: 'page', dimension_value: 'get-started', count: 5 },
  // Previous 7d window (2026-12-11 .. 2026-12-17)
  { day: '2026-12-15', scope: 'portal', actor_role: 'member', event_type: 'portal_visit', dimension_key: '', dimension_value: '', count: 5 },
  { day: '2026-12-15', scope: 'portal', actor_role: 'member', event_type: 'login_success', dimension_key: '', dimension_value: '', count: 4 },
]

const EMPTY_CLUB = {
  rolesClaimed: 8,
  speechesLogged: 3,
  evaluationsSubmitted: 2,
  audienceNotesSubmitted: 5,
  enquiries: 4,
  signups: 2,
}

describe('aggregateUsageReport', () => {
  it('computes timeframe windows and bucket modes', () => {
    expect(getTimeframeWindow('7d', NOW)).toEqual({
      timeframe: '7d',
      startDay: '2026-12-18',
      endDay: '2026-12-24',
      prevStartDay: '2026-12-11',
      prevEndDay: '2026-12-17',
      bucketMode: 'day',
    })
    expect(getTimeframeWindow('90d', NOW).bucketMode).toBe('week')
    expect(getTimeframeWindow('12m', NOW).bucketMode).toBe('month')
    expect(getTimeframeWindow('all', NOW).prevStartDay).toBeNull()
  })

  it('handles delta edge cases cleanly', () => {
    expect(computeDelta(5, 0)).toEqual({ current: 5, previous: 0, percentChange: null, direction: 'up' })
    expect(computeDelta(0, 0)).toEqual({ current: 0, previous: 0, percentChange: 0, direction: 'flat' })
    expect(computeDelta(2, 4)).toEqual({ current: 2, previous: 4, percentChange: -50, direction: 'down' })
    expect(computeDelta(10, null)).toEqual({ current: 10, previous: null, percentChange: null, direction: 'none' })
  })

  it('separates members, combined, and admins views', () => {
    const memberReport = aggregateUsageReport({
      rows: SAMPLE_ROWS,
      earliestDay: '2026-12-15',
      clubActivity: EMPTY_CLUB,
      clubActivityPrev: null,
      timeframe: '7d',
      audience: 'member',
      nowUtc: NOW,
    })

    expect(memberReport.portal.visits.current).toBe(10)
    expect(memberReport.portal.visits.previous).toBe(5)
    expect(memberReport.portal.visits.percentChange).toBe(100)
    expect(memberReport.portal.logins.current).toBe(4)
    expect(memberReport.portal.loginFriction.current).toBe(3)
    expect(memberReport.portal.frictionAppliesToAudience).toBe(true)
    expect(memberReport.portal.installsIos).toBe(2)
    expect(memberReport.portal.installsAndroid).toBe(1)
    expect(memberReport.portal.clubActivity.feedbackGiven.current).toBe(7)
    expect(memberReport.publicSite.visits.current).toBe(15)
    expect(memberReport.publicSite.pageViews.current).toBe(17)
    expect(memberReport.publicSite.conversionPageViews.current).toBe(5)

    const allReport = aggregateUsageReport({
      rows: SAMPLE_ROWS,
      earliestDay: '2026-12-15',
      clubActivity: EMPTY_CLUB,
      clubActivityPrev: null,
      timeframe: '7d',
      audience: 'all',
      nowUtc: NOW,
    })
    expect(allReport.portal.visits.current).toBe(30)
    expect(allReport.portal.logins.current).toBe(11)

    const adminReport = aggregateUsageReport({
      rows: SAMPLE_ROWS,
      earliestDay: '2026-12-15',
      clubActivity: EMPTY_CLUB,
      clubActivityPrev: null,
      timeframe: '7d',
      audience: 'admin',
      nowUtc: NOW,
    })
    expect(adminReport.portal.visits.current).toBe(20)
    expect(adminReport.portal.frictionAppliesToAudience).toBe(false)
  })

  it('escapes CSV cells against formula injection and builds clean CSV', () => {
    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()")
    expect(escapeCsvCell('+1+1')).toBe("'+1+1")
    expect(escapeCsvCell('-2')).toBe("'-2")
    expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(escapeCsvCell('Hello, "World"')).toBe('"Hello, ""World"""')

    const report = aggregateUsageReport({
      rows: SAMPLE_ROWS,
      earliestDay: '2026-12-15',
      clubActivity: EMPTY_CLUB,
      clubActivityPrev: null,
      timeframe: '7d',
      audience: 'member',
      nowUtc: NOW,
    })
    const csv = buildUsageCsv(report)
    expect(csv).toContain('Portal Visits,10,5')
    expect(csv).toContain('Public Visits,15,0')
    expect(csv).toContain('2026-12-24,10,4,15 | 17')
  })
})
