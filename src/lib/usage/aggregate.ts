import {
  PORTAL_SECTIONS,
  PUBLIC_PAGES,
  USAGE_OS_VALUES,
  USAGE_REFERRERS,
  USAGE_SURFACES,
  type UsageActorRole,
  type UsageDailyStatRow,
} from './schema'

export type UsageTimeframe = '7d' | '30d' | '90d' | '12m' | 'all'
export type UsageAudience = 'member' | 'all' | 'admin'
export type BucketMode = 'day' | 'week' | 'month'

export const USAGE_TIMEFRAMES: readonly { value: UsageTimeframe; label: string }[] = [
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '90d', label: '90d' },
  { value: '12m', label: '12m' },
  { value: 'all', label: 'All time' },
]

export const USAGE_AUDIENCES: readonly { value: UsageAudience; label: string }[] = [
  { value: 'member', label: 'Members only' },
  { value: 'all', label: 'Members + Admins' },
  { value: 'admin', label: 'Admins only' },
]

export interface TimeframeWindow {
  timeframe: UsageTimeframe
  startDay: string | null
  endDay: string
  prevStartDay: string | null
  prevEndDay: string | null
  bucketMode: BucketMode
}

export interface DeltaMetric {
  current: number
  previous: number | null
  percentChange: number | null
  direction: 'up' | 'down' | 'flat' | 'none'
}

export interface BreakdownItem {
  key: string
  label: string
  count: number
  percent: number
}

export interface TimeSeriesPoint {
  bucket: string
  label: string
  primary: number
  secondary: number
}

export interface ClubActivityCounts {
  rolesClaimed: number
  speechesLogged: number
  evaluationsSubmitted: number
  audienceNotesSubmitted: number
  enquiries: number
  signups: number
}

export interface UsageReport {
  timeframe: UsageTimeframe
  audience: UsageAudience
  window: TimeframeWindow
  earliestDay: string | null
  totalTrackedEvents: number
  portal: {
    visits: DeltaMetric
    logins: DeltaMetric
    loginFriction: DeltaMetric
    failedLogins: number
    passwordResets: number
    frictionAppliesToAudience: boolean
    appInstalls: DeltaMetric
    installsIos: number
    installsAndroid: number
    installsOther: number
    offlineSyncs: DeltaMetric
    series: TimeSeriesPoint[]
    surfaces: BreakdownItem[]
    os: BreakdownItem[]
    sections: BreakdownItem[]
    resourcesAndOffline: {
      guideViews: number
      pdfOpens: number
      pdfPins: number
      videoPlays: number
      offlineShellOpens: number
      offlineDraftsQueued: number
      offlineDraftsSynced: number
      installPromptAccepted: number
      installPromptDismissed: number
      installBannerDismissed: number
    }
    clubActivity: {
      rolesClaimed: DeltaMetric
      speechesLogged: DeltaMetric
      feedbackGiven: DeltaMetric
      evaluationsSubmitted: number
      audienceNotesSubmitted: number
      enquiries: DeltaMetric
      signups: DeltaMetric
    }
  }
  publicSite: {
    visits: DeltaMetric
    pageViews: DeltaMetric
    conversionPageViews: DeltaMetric
    series: TimeSeriesPoint[]
    pages: BreakdownItem[]
    surfaces: BreakdownItem[]
    os: BreakdownItem[]
    referrers: BreakdownItem[]
  }
}

export function parseUsageTimeframe(raw?: string | string[]): UsageTimeframe {
  const val = Array.isArray(raw) ? raw[0] : raw
  if (val === '7d' || val === '30d' || val === '90d' || val === '12m' || val === 'all') {
    return val
  }
  return '30d'
}

export function parseUsageAudience(raw?: string | string[]): UsageAudience {
  const val = Array.isArray(raw) ? raw[0] : raw
  if (val === 'member' || val === 'all' || val === 'admin') {
    return val
  }
  return 'member'
}

function toUtcDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function parseUtcDay(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`)
}

function addUtcDays(day: string, days: number): string {
  const dt = parseUtcDay(day)
  dt.setUTCDate(dt.getUTCDate() + days)
  return toUtcDay(dt)
}

export function getTimeframeWindow(
  timeframe: UsageTimeframe,
  nowUtc: Date = new Date(),
): TimeframeWindow {
  const endDay = toUtcDay(nowUtc)
  if (timeframe === 'all') {
    return {
      timeframe,
      startDay: null,
      endDay,
      prevStartDay: null,
      prevEndDay: null,
      bucketMode: 'month',
    }
  }

  const lengthDays =
    timeframe === '7d' ? 7 : timeframe === '30d' ? 30 : timeframe === '90d' ? 90 : 365
  const bucketMode: BucketMode = timeframe === '12m' ? 'month' : timeframe === '90d' ? 'week' : 'day'

  const startDay = addUtcDays(endDay, -(lengthDays - 1))
  const prevEndDay = addUtcDays(startDay, -1)
  const prevStartDay = addUtcDays(prevEndDay, -(lengthDays - 1))

  return {
    timeframe,
    startDay,
    endDay,
    prevStartDay,
    prevEndDay,
    bucketMode,
  }
}

export function computeDelta(current: number, previous: number | null): DeltaMetric {
  if (previous === null) {
    return { current, previous: null, percentChange: null, direction: 'none' }
  }
  if (current === previous) {
    return { current, previous, percentChange: 0, direction: 'flat' }
  }
  if (previous === 0) {
    return {
      current,
      previous,
      percentChange: null,
      direction: current > 0 ? 'up' : 'flat',
    }
  }
  const pct = Math.round(((current - previous) / previous) * 100)
  return {
    current,
    previous,
    percentChange: pct,
    direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat',
  }
}

function getBucketKey(day: string, mode: BucketMode): string {
  if (mode === 'day') return day
  if (mode === 'month') return day.slice(0, 7)
  // ISO week start (Monday UTC)
  const dt = parseUtcDay(day)
  const dow = dt.getUTCDay()
  const diff = dow === 0 ? -6 : 1 - dow
  dt.setUTCDate(dt.getUTCDate() + diff)
  return toUtcDay(dt)
}

function formatBucketLabel(bucket: string, mode: BucketMode): string {
  if (mode === 'month') {
    const dt = parseUtcDay(`${bucket}-01`)
    return dt.toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
  }
  const dt = parseUtcDay(bucket)
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

function generateBucketKeys(
  startDay: string,
  endDay: string,
  mode: BucketMode,
): string[] {
  const keys: string[] = []
  const seen = new Set<string>()
  let cursor = startDay
  let safety = 0
  while (cursor <= endDay && safety < 4000) {
    const key = getBucketKey(cursor, mode)
    if (!seen.has(key)) {
      seen.add(key)
      keys.push(key)
    }
    cursor = addUtcDays(cursor, mode === 'month' ? 15 : 1)
    safety += 1
  }
  const endKey = getBucketKey(endDay, mode)
  if (!seen.has(endKey)) keys.push(endKey)
  return keys
}

function roleMatchesAudience(actorRole: UsageActorRole, audience: UsageAudience): boolean {
  if (audience === 'all') return actorRole === 'member' || actorRole === 'admin'
  return actorRole === audience
}

function sumRows(
  rows: UsageDailyStatRow[],
  predicate: (r: UsageDailyStatRow) => boolean,
): number {
  let total = 0
  for (const r of rows) {
    if (predicate(r)) total += r.count
  }
  return total
}

function buildBreakdown(
  keys: readonly string[],
  labels: Record<string, string>,
  rows: UsageDailyStatRow[],
  predicate: (r: UsageDailyStatRow) => boolean,
  sortByCount = true,
): BreakdownItem[] {
  const counts = new Map<string, number>()
  for (const k of keys) counts.set(k, 0)
  for (const r of rows) {
    if (!predicate(r)) continue
    counts.set(r.dimension_value, (counts.get(r.dimension_value) ?? 0) + r.count)
  }
  const total = Array.from(counts.values()).reduce((acc, n) => acc + n, 0)
  const items = Array.from(counts.entries()).map(([key, count]) => ({
    key,
    label: labels[key] ?? key,
    count,
    percent: total > 0 ? Math.round((count / total) * 100) : 0,
  }))
  if (sortByCount) {
    items.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  }
  return items
}

export const SURFACE_LABELS: Record<string, string> = {
  installed_app: 'Installed App',
  mobile_web: 'Mobile Web',
  desktop_web: 'Desktop Web',
  in_app_browser: 'In-App Browser',
}

export const OS_LABELS: Record<string, string> = {
  ios: 'iOS / iPadOS',
  android: 'Android',
  desktop: 'Desktop',
  other: 'Other',
}

export const REFERRER_LABELS: Record<string, string> = {
  direct: 'Direct',
  search: 'Search',
  social: 'Social',
  other: 'Other',
}

export const PORTAL_SECTION_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  speeches: 'Speeches',
  resources: 'Resources',
  profile: 'Profile',
}

export const PUBLIC_PAGE_LABELS: Record<string, string> = {
  home: 'Home (/)',
  meetings: 'Meetings',
  news: 'News',
  'get-started': 'Get Started',
  join: 'Join',
  about: 'About',
  contact: 'Contact',
}

export function aggregateUsageReport(params: {
  rows: UsageDailyStatRow[]
  earliestDay: string | null
  clubActivity: ClubActivityCounts
  clubActivityPrev: ClubActivityCounts | null
  timeframe: UsageTimeframe
  audience: UsageAudience
  nowUtc?: Date
}): UsageReport {
  const { rows, earliestDay, clubActivity, clubActivityPrev, timeframe, audience } = params
  const window = getTimeframeWindow(timeframe, params.nowUtc)

  const inCurrent = (r: UsageDailyStatRow) =>
    (window.startDay === null || r.day >= window.startDay) && r.day <= window.endDay
  const inPrev = (r: UsageDailyStatRow) =>
    window.prevStartDay !== null &&
    window.prevEndDay !== null &&
    r.day >= window.prevStartDay &&
    r.day <= window.prevEndDay

  const currentRows = rows.filter(inCurrent)
  const prevRows = window.prevStartDay ? rows.filter(inPrev) : []

  const isPortalAud = (r: UsageDailyStatRow) =>
    r.scope === 'portal' && roleMatchesAudience(r.actor_role, audience)
  const isPortalUnauth = (r: UsageDailyStatRow) =>
    r.scope === 'portal' && r.actor_role === 'public'
  const isPublic = (r: UsageDailyStatRow) => r.scope === 'public'

  // Unauthenticated friction metrics apply to Members & Combined views (cannot distinguish admin before login)
  const frictionAppliesToAudience = audience !== 'admin'

  const portalVisits = sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'portal_visit' && r.dimension_key === '')
  const portalVisitsPrev = window.prevStartDay
    ? sumRows(prevRows, (r) => isPortalAud(r) && r.event_type === 'portal_visit' && r.dimension_key === '')
    : null

  const portalLogins = sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'login_success' && r.dimension_key === '')
  const portalLoginsPrev = window.prevStartDay
    ? sumRows(prevRows, (r) => isPortalAud(r) && r.event_type === 'login_success' && r.dimension_key === '')
    : null

  const failedLogins = frictionAppliesToAudience
    ? sumRows(currentRows, (r) => isPortalUnauth(r) && r.event_type === 'login_failed' && r.dimension_key === '')
    : 0
  const passwordResets = frictionAppliesToAudience
    ? sumRows(currentRows, (r) => isPortalUnauth(r) && r.event_type === 'password_reset_requested' && r.dimension_key === '')
    : 0
  const failedLoginsPrev = frictionAppliesToAudience && window.prevStartDay
    ? sumRows(prevRows, (r) => isPortalUnauth(r) && r.event_type === 'login_failed' && r.dimension_key === '')
    : null
  const passwordResetsPrev = frictionAppliesToAudience && window.prevStartDay
    ? sumRows(prevRows, (r) => isPortalUnauth(r) && r.event_type === 'password_reset_requested' && r.dimension_key === '')
    : null

  const appInstalls = sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'app_installed' && r.dimension_key === '')
  const appInstallsPrev = window.prevStartDay
    ? sumRows(prevRows, (r) => isPortalAud(r) && r.event_type === 'app_installed' && r.dimension_key === '')
    : null
  const installsIos = sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'app_installed' && r.dimension_key === 'os' && r.dimension_value === 'ios')
  const installsAndroid = sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'app_installed' && r.dimension_key === 'os' && r.dimension_value === 'android')
  const installsOther = Math.max(0, appInstalls - installsIos - installsAndroid)

  const offlineDraftsSynced = sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'offline_draft_synced')
  const offlineDraftsSyncedPrev = window.prevStartDay
    ? sumRows(prevRows, (r) => isPortalAud(r) && r.event_type === 'offline_draft_synced')
    : null

  const seriesStart = window.startDay ?? earliestDay ?? window.endDay
  const effectiveMode: BucketMode =
    timeframe === 'all' && seriesStart
      ? parseUtcDay(window.endDay).getTime() - parseUtcDay(seriesStart).getTime() > 120 * 86400000
        ? 'month'
        : parseUtcDay(window.endDay).getTime() - parseUtcDay(seriesStart).getTime() > 35 * 86400000
          ? 'week'
          : 'day'
      : window.bucketMode

  const bucketKeys = generateBucketKeys(seriesStart, window.endDay, effectiveMode)

  const portalSeriesMap = new Map<string, { primary: number; secondary: number }>()
  const publicSeriesMap = new Map<string, { primary: number; secondary: number }>()
  for (const key of bucketKeys) {
    portalSeriesMap.set(key, { primary: 0, secondary: 0 })
    publicSeriesMap.set(key, { primary: 0, secondary: 0 })
  }

  for (const r of currentRows) {
    const bucket = getBucketKey(r.day, effectiveMode)
    const portalSlot = portalSeriesMap.get(bucket)
    if (portalSlot && isPortalAud(r) && r.dimension_key === '') {
      if (r.event_type === 'portal_visit') portalSlot.primary += r.count
      if (r.event_type === 'login_success') portalSlot.secondary += r.count
    }
    const pubSlot = publicSeriesMap.get(bucket)
    if (pubSlot && isPublic(r)) {
      if (r.event_type === 'public_visit' && r.dimension_key === '') pubSlot.primary += r.count
      if (r.event_type === 'public_page_view' && r.dimension_key === 'page') pubSlot.secondary += r.count
    }
  }

  const portalSeries: TimeSeriesPoint[] = bucketKeys.map((bucket) => ({
    bucket,
    label: formatBucketLabel(bucket, effectiveMode),
    primary: portalSeriesMap.get(bucket)?.primary ?? 0,
    secondary: portalSeriesMap.get(bucket)?.secondary ?? 0,
  }))

  const publicSeries: TimeSeriesPoint[] = bucketKeys.map((bucket) => ({
    bucket,
    label: formatBucketLabel(bucket, effectiveMode),
    primary: publicSeriesMap.get(bucket)?.primary ?? 0,
    secondary: publicSeriesMap.get(bucket)?.secondary ?? 0,
  }))

  const publicVisits = sumRows(currentRows, (r) => isPublic(r) && r.event_type === 'public_visit' && r.dimension_key === '')
  const publicVisitsPrev = window.prevStartDay
    ? sumRows(prevRows, (r) => isPublic(r) && r.event_type === 'public_visit' && r.dimension_key === '')
    : null

  const publicPageViews = sumRows(currentRows, (r) => isPublic(r) && r.event_type === 'public_page_view' && r.dimension_key === 'page')
  const publicPageViewsPrev = window.prevStartDay
    ? sumRows(prevRows, (r) => isPublic(r) && r.event_type === 'public_page_view' && r.dimension_key === 'page')
    : null

  const conversionViews = sumRows(
    currentRows,
    (r) =>
      isPublic(r) &&
      r.event_type === 'public_page_view' &&
      r.dimension_key === 'page' &&
      (r.dimension_value === 'get-started' || r.dimension_value === 'join'),
  )
  const conversionViewsPrev = window.prevStartDay
    ? sumRows(
        prevRows,
        (r) =>
          isPublic(r) &&
          r.event_type === 'public_page_view' &&
          r.dimension_key === 'page' &&
          (r.dimension_value === 'get-started' || r.dimension_value === 'join'),
      )
    : null

  const totalTrackedEvents = sumRows(rows, () => true)

  const feedbackCurrent = clubActivity.evaluationsSubmitted + clubActivity.audienceNotesSubmitted
  const feedbackPrev = clubActivityPrev
    ? clubActivityPrev.evaluationsSubmitted + clubActivityPrev.audienceNotesSubmitted
    : null

  return {
    timeframe,
    audience,
    window: { ...window, bucketMode: effectiveMode },
    earliestDay,
    totalTrackedEvents,
    portal: {
      visits: computeDelta(portalVisits, portalVisitsPrev),
      logins: computeDelta(portalLogins, portalLoginsPrev),
      loginFriction: computeDelta(
        failedLogins + passwordResets,
        failedLoginsPrev !== null && passwordResetsPrev !== null
          ? failedLoginsPrev + passwordResetsPrev
          : null,
      ),
      failedLogins,
      passwordResets,
      frictionAppliesToAudience,
      appInstalls: computeDelta(appInstalls, appInstallsPrev),
      installsIos,
      installsAndroid,
      installsOther,
      offlineSyncs: computeDelta(offlineDraftsSynced, offlineDraftsSyncedPrev),
      series: portalSeries,
      surfaces: buildBreakdown(
        USAGE_SURFACES,
        SURFACE_LABELS,
        currentRows,
        (r) => isPortalAud(r) && r.event_type === 'portal_visit' && r.dimension_key === 'surface',
      ),
      os: buildBreakdown(
        USAGE_OS_VALUES,
        OS_LABELS,
        currentRows,
        (r) => isPortalAud(r) && r.event_type === 'portal_visit' && r.dimension_key === 'os',
      ),
      sections: buildBreakdown(
        PORTAL_SECTIONS,
        PORTAL_SECTION_LABELS,
        currentRows,
        (r) => isPortalAud(r) && r.event_type === 'portal_section_view' && r.dimension_key === 'section',
      ),
      resourcesAndOffline: {
        guideViews: sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'resource_guide_view'),
        pdfOpens: sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'resource_pdf_open'),
        pdfPins: sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'resource_pdf_pin'),
        videoPlays: sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'video_guide_play'),
        offlineShellOpens: sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'offline_shell_open'),
        offlineDraftsQueued: sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'offline_draft_queued'),
        offlineDraftsSynced,
        installPromptAccepted: sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'install_prompt_accepted'),
        installPromptDismissed: sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'install_prompt_dismissed'),
        installBannerDismissed: sumRows(currentRows, (r) => isPortalAud(r) && r.event_type === 'install_banner_dismissed'),
      },
      clubActivity: {
        rolesClaimed: computeDelta(clubActivity.rolesClaimed, clubActivityPrev?.rolesClaimed ?? null),
        speechesLogged: computeDelta(clubActivity.speechesLogged, clubActivityPrev?.speechesLogged ?? null),
        feedbackGiven: computeDelta(feedbackCurrent, feedbackPrev),
        evaluationsSubmitted: clubActivity.evaluationsSubmitted,
        audienceNotesSubmitted: clubActivity.audienceNotesSubmitted,
        enquiries: computeDelta(clubActivity.enquiries, clubActivityPrev?.enquiries ?? null),
        signups: computeDelta(clubActivity.signups, clubActivityPrev?.signups ?? null),
      },
    },
    publicSite: {
      visits: computeDelta(publicVisits, publicVisitsPrev),
      pageViews: computeDelta(publicPageViews, publicPageViewsPrev),
      conversionPageViews: computeDelta(conversionViews, conversionViewsPrev),
      series: publicSeries,
      pages: buildBreakdown(
        PUBLIC_PAGES,
        PUBLIC_PAGE_LABELS,
        currentRows,
        (r) => isPublic(r) && r.event_type === 'public_page_view' && r.dimension_key === 'page',
      ),
      surfaces: buildBreakdown(
        USAGE_SURFACES,
        SURFACE_LABELS,
        currentRows,
        (r) => isPublic(r) && r.event_type === 'public_visit' && r.dimension_key === 'surface',
      ),
      os: buildBreakdown(
        USAGE_OS_VALUES,
        OS_LABELS,
        currentRows,
        (r) => isPublic(r) && r.event_type === 'public_visit' && r.dimension_key === 'os',
      ),
      referrers: buildBreakdown(
        USAGE_REFERRERS,
        REFERRER_LABELS,
        currentRows,
        (r) => isPublic(r) && r.event_type === 'public_visit' && r.dimension_key === 'referrer',
      ),
    },
  }
}

/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection
 * (cells starting with =, +, -, @, tab, or CR are prefixed with a single quote).
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  let text = String(value)
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

export function buildUsageCsv(report: UsageReport): string {
  const rows: (string | number | null)[][] = []
  const push = (...cols: (string | number | null)[]) => rows.push(cols)

  push('Section', 'Metric', 'Value', 'Previous Period')
  push('Meta', 'Timeframe', report.timeframe, '')
  push('Meta', 'Portal Audience', report.audience, '')
  push('Meta', 'Window Start (UTC)', report.window.startDay ?? 'All time', '')
  push('Meta', 'Window End (UTC)', report.window.endDay, '')
  push('Meta', 'Earliest Tracked Day', report.earliestDay ?? 'None yet', '')

  push('Portal KPI', 'Portal Visits', report.portal.visits.current, report.portal.visits.previous)
  push('Portal KPI', 'Successful Logins', report.portal.logins.current, report.portal.logins.previous)
  push(
    'Portal KPI',
    'Login Friction (Failed + Resets)',
    report.portal.frictionAppliesToAudience ? report.portal.loginFriction.current : 'N/A',
    report.portal.frictionAppliesToAudience ? report.portal.loginFriction.previous : '',
  )
  push('Portal KPI', 'App Installs (Total)', report.portal.appInstalls.current, report.portal.appInstalls.previous)
  push('Portal KPI', 'App Installs (iOS)', report.portal.installsIos, '')
  push('Portal KPI', 'App Installs (Android)', report.portal.installsAndroid, '')
  push('Portal KPI', 'Offline Drafts Synced', report.portal.offlineSyncs.current, report.portal.offlineSyncs.previous)

  push('Portal Resources & PWA', 'Guide Views', report.portal.resourcesAndOffline.guideViews, '')
  push('Portal Resources & PWA', 'PDF Opens', report.portal.resourcesAndOffline.pdfOpens, '')
  push('Portal Resources & PWA', 'PDF Offline Pins', report.portal.resourcesAndOffline.pdfPins, '')
  push('Portal Resources & PWA', 'Video Guide Plays', report.portal.resourcesAndOffline.videoPlays, '')
  push('Portal Resources & PWA', 'Offline Shell Opens', report.portal.resourcesAndOffline.offlineShellOpens, '')
  push('Portal Resources & PWA', 'Offline Drafts Queued', report.portal.resourcesAndOffline.offlineDraftsQueued, '')
  push('Portal Resources & PWA', 'Install Prompt Accepted', report.portal.resourcesAndOffline.installPromptAccepted, '')
  push('Portal Resources & PWA', 'Install Prompt Dismissed', report.portal.resourcesAndOffline.installPromptDismissed, '')
  push('Portal Resources & PWA', 'Install Banner Dismissed', report.portal.resourcesAndOffline.installBannerDismissed, '')

  push('Club Activity', 'Roles Claimed', report.portal.clubActivity.rolesClaimed.current, report.portal.clubActivity.rolesClaimed.previous)
  push('Club Activity', 'Speeches Logged', report.portal.clubActivity.speechesLogged.current, report.portal.clubActivity.speechesLogged.previous)
  push('Club Activity', 'Feedback & Evaluations', report.portal.clubActivity.feedbackGiven.current, report.portal.clubActivity.feedbackGiven.previous)
  push('Club Activity', 'Public Enquiries', report.portal.clubActivity.enquiries.current, report.portal.clubActivity.enquiries.previous)
  push('Club Activity', 'Event Signups', report.portal.clubActivity.signups.current, report.portal.clubActivity.signups.previous)

  push('Public KPI', 'Public Visits', report.publicSite.visits.current, report.publicSite.visits.previous)
  push('Public KPI', 'Public Page Views', report.publicSite.pageViews.current, report.publicSite.pageViews.previous)
  push('Public KPI', 'Get Started & Join Views', report.publicSite.conversionPageViews.current, report.publicSite.conversionPageViews.previous)

  for (const item of report.portal.surfaces) push('Portal Surface', item.label, item.count, `${item.percent}%`)
  for (const item of report.portal.os) push('Portal OS', item.label, item.count, `${item.percent}%`)
  for (const item of report.portal.sections) push('Portal Section', item.label, item.count, `${item.percent}%`)
  for (const item of report.publicSite.pages) push('Public Page', item.label, item.count, `${item.percent}%`)
  for (const item of report.publicSite.surfaces) push('Public Surface', item.label, item.count, `${item.percent}%`)
  for (const item of report.publicSite.os) push('Public OS', item.label, item.count, `${item.percent}%`)
  for (const item of report.publicSite.referrers) push('Public Referrer', item.label, item.count, `${item.percent}%`)

  push('', '', '', '')
  push('Time Series Bucket', 'Portal Visits', 'Portal Logins', 'Public Visits | Public Page Views')
  for (let i = 0; i < report.portal.series.length; i += 1) {
    const p = report.portal.series[i]
    const pub = report.publicSite.series[i]
    push(p.bucket, p.primary, p.secondary, `${pub?.primary ?? 0} | ${pub?.secondary ?? 0}`)
  }

  return rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n')
}
