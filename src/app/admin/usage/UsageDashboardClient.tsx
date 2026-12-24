'use client'

import Link from 'next/link'
import { Download } from 'lucide-react'
import {
  buildUsageCsv,
  USAGE_AUDIENCES,
  USAGE_TIMEFRAMES,
  type BreakdownItem,
  type DeltaMetric,
  type TimeSeriesPoint,
  type UsageAudience,
  type UsageReport,
  type UsageTimeframe,
} from '@/lib/usage/aggregate'

function formatDayHuman(day: string): string {
  const dt = new Date(`${day}T00:00:00.000Z`)
  if (Number.isNaN(dt.getTime())) return day
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function DeltaBadge({ metric, label }: { metric: DeltaMetric; label?: string }) {
  if (metric.direction === 'none') return null
  if (metric.direction === 'flat') {
    return (
      <span className="usage-delta usage-delta--flat" title={label ?? 'No change vs prior period'}>
        0%
      </span>
    )
  }
  const arrow = metric.direction === 'up' ? '▲' : '▼'
  const text =
    metric.percentChange === null
      ? `${arrow} New`
      : `${arrow} ${Math.abs(metric.percentChange)}%`
  const title =
    metric.previous !== null
      ? `${label ?? 'Previous period'}: ${metric.previous.toLocaleString('en-GB')}`
      : label
  return (
    <span
      className={`usage-delta usage-delta--${metric.direction}`}
      title={title}
    >
      {text}
    </span>
  )
}

function UsageTrendChart({
  title,
  primaryLabel,
  secondaryLabel,
  series,
  bucketMode,
}: {
  title: string
  primaryLabel: string
  secondaryLabel: string
  series: TimeSeriesPoint[]
  bucketMode: 'day' | 'week' | 'month'
}) {
  const hasAny = series.some((pt) => pt.primary > 0 || pt.secondary > 0)
  const chartWidth = 760
  const chartHeight = 230
  const padLeft = 42
  const padRight = 18
  const padTop = 18
  const padBottom = 38
  const plotWidth = chartWidth - padLeft - padRight
  const plotHeight = chartHeight - padTop - padBottom

  const rawMax = series.reduce(
    (max, pt) => Math.max(max, pt.primary, pt.secondary),
    0,
  )
  const yMax = Math.max(4, Math.ceil(rawMax / 4) * 4)
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(yMax * t))

  const xForIndex = (idx: number) => {
    if (series.length <= 1) return padLeft + plotWidth / 2
    return padLeft + (idx / (series.length - 1)) * plotWidth
  }
  const yForValue = (val: number) => padTop + plotHeight - (val / yMax) * plotHeight

  const primaryPoints = series
    .map((pt, i) => `${xForIndex(i).toFixed(1)},${yForValue(pt.primary).toFixed(1)}`)
    .join(' ')
  const secondaryPoints = series
    .map((pt, i) => `${xForIndex(i).toFixed(1)},${yForValue(pt.secondary).toFixed(1)}`)
    .join(' ')

  const xStep = Math.max(1, Math.ceil(series.length / 7))

  return (
    <div className="wsc-card usage-chart-card">
      <div className="usage-chart-card__header">
        <h3 className="usage-chart-card__title">
          {title} ({bucketMode === 'day' ? 'daily' : bucketMode === 'week' ? 'weekly' : 'monthly'})
        </h3>
        <div className="usage-chart-legend" aria-hidden="true">
          <span className="usage-legend-item">
            <span className="usage-legend-swatch usage-legend-swatch--primary" />
            {primaryLabel}
          </span>
          <span className="usage-legend-item">
            <span className="usage-legend-swatch usage-legend-swatch--secondary" />
            {secondaryLabel}
          </span>
        </div>
      </div>

      {!hasAny ? (
        <div className="usage-chart-empty">
          No recorded {primaryLabel.toLowerCase()} or {secondaryLabel.toLowerCase()} in this
          timeframe yet.
        </div>
      ) : (
        <div className="usage-chart-wrap">
          <svg
            className="usage-chart-svg"
            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            role="img"
            aria-label={`${title}: ${primaryLabel} and ${secondaryLabel} over ${series.length} ${bucketMode} buckets`}
          >
            <title>{title}</title>
            <desc>
              Trend chart comparing {primaryLabel} and {secondaryLabel} across {series.length}{' '}
              {bucketMode} intervals.
            </desc>

            {yTicks.map((tick) => {
              const y = yForValue(tick)
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={chartWidth - padRight}
                    y2={y}
                    stroke="var(--rule-soft)"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="var(--ink-3)"
                    fontSize="11"
                    fontFamily="var(--mono)"
                  >
                    {tick}
                  </text>
                </g>
              )
            })}

            {series.length > 1 ? (
              <>
                <polyline
                  fill="none"
                  stroke="var(--clay)"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={primaryPoints}
                />
                <polyline
                  fill="none"
                  stroke="var(--sage)"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={secondaryPoints}
                />
              </>
            ) : null}

            {series.map((pt, i) => {
              const x = xForIndex(i)
              const showLabel = i % xStep === 0 || i === series.length - 1
              return (
                <g key={pt.bucket}>
                  {(series.length <= 35 || pt.primary > 0) && (
                    <circle
                      cx={x}
                      cy={yForValue(pt.primary)}
                      r={series.length <= 14 ? 3.5 : 2.5}
                      fill="var(--clay)"
                    >
                      <title>
                        {pt.label}: {pt.primary} {primaryLabel}
                      </title>
                    </circle>
                  )}
                  {(series.length <= 35 || pt.secondary > 0) && (
                    <circle
                      cx={x}
                      cy={yForValue(pt.secondary)}
                      r={series.length <= 14 ? 3.5 : 2.5}
                      fill="var(--sage)"
                    >
                      <title>
                        {pt.label}: {pt.secondary} {secondaryLabel}
                      </title>
                    </circle>
                  )}
                  {showLabel && (
                    <text
                      x={x}
                      y={chartHeight - 12}
                      textAnchor={
                        i === 0
                          ? 'start'
                          : i === series.length - 1
                            ? 'end'
                            : 'middle'
                      }
                      fill="var(--ink-3)"
                      fontSize="11"
                      fontFamily="var(--mono)"
                    >
                      {pt.label}
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </div>
  )
}

function BreakdownList({
  items,
  variant = 'clay',
}: {
  items: BreakdownItem[]
  variant?: 'clay' | 'sage' | 'gold'
}) {
  const maxCount = Math.max(1, ...items.map((i) => i.count))
  const fillClass =
    variant === 'sage'
      ? 'usage-bar-fill usage-bar-fill--sage'
      : variant === 'gold'
        ? 'usage-bar-fill usage-bar-fill--gold'
        : 'usage-bar-fill'

  return (
    <ul className="usage-bars">
      {items.map((item) => {
        const widthPct = item.count === 0 ? 0 : Math.max(4, Math.round((item.count / maxCount) * 100))
        return (
          <li key={item.key} className="usage-bar-row">
            <div className="usage-bar-meta">
              <span className="usage-bar-label">{item.label}</span>
              <span className="usage-bar-stats">
                {item.count.toLocaleString('en-GB')} ({item.percent}%)
              </span>
            </div>
            <div className="usage-bar-track" aria-hidden="true">
              <div className={fillClass} style={{ width: `${widthPct}%` }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function buildHref(range: UsageTimeframe, role: UsageAudience): string {
  const params = new URLSearchParams()
  params.set('range', range)
  params.set('role', role)
  return `/admin/usage?${params.toString()}`
}

export default function UsageDashboardClient({
  report,
  tableUnavailable,
}: {
  report: UsageReport
  tableUnavailable: boolean
}) {
  function handleExportCsv() {
    const csv = buildUsageCsv(report)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `wsc-usage-${report.timeframe}-${report.audience}-${report.window.endDay}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const audienceLabel =
    USAGE_AUDIENCES.find((a) => a.value === report.audience)?.label ?? 'Members only'

  return (
    <div className="usage-page">
      <header className="usage-header">
        <span className="wsc-eyebrow">Admin · Analytics</span>
        <h1>Usage Statistics</h1>
        <p className="usage-subtitle">
          High-level, privacy-first daily aggregate counts across the member portal, phone app,
          and public website. No individual users, IP addresses, or tracking cookies are stored.
        </p>
      </header>

      <div className="usage-controls" role="region" aria-label="Dashboard filters">
        <div className="usage-control-group">
          <span className="usage-control-label">Timeframe</span>
          <nav className="usage-segmented" aria-label="Timeframe">
            {USAGE_TIMEFRAMES.map((tf) => {
              const active = report.timeframe === tf.value
              return (
                <Link
                  key={tf.value}
                  href={buildHref(tf.value, report.audience)}
                  className={`usage-seg-btn${active ? ' is-active' : ''}`}
                  aria-current={active ? 'true' : undefined}
                >
                  {tf.label}
                </Link>
              )
            })}
          </nav>
        </div>

        <div className="usage-control-group">
          <span className="usage-control-label">Portal audience</span>
          <nav className="usage-segmented" aria-label="Portal audience">
            {USAGE_AUDIENCES.map((aud) => {
              const active = report.audience === aud.value
              return (
                <Link
                  key={aud.value}
                  href={buildHref(report.timeframe, aud.value)}
                  className={`usage-seg-btn${active ? ' is-active' : ''}`}
                  aria-current={active ? 'true' : undefined}
                >
                  {aud.label}
                </Link>
              )
            })}
          </nav>
        </div>

        <div className="usage-export-wrap">
          <button
            type="button"
            className="wsc-btn wsc-btn-ghost usage-export-btn"
            onClick={handleExportCsv}
          >
            <Download size={16} aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </div>

      {tableUnavailable ? (
        <div className="usage-notice usage-notice--warn" role="status">
          <strong>Usage stats table not yet migrated in this environment.</strong>
          <span>
            Apply <code>supabase/migrations/20261224120000_usage_daily_stats.sql</code> to start
            collecting event counters. Club Activity Rollups below are live from existing tables.
          </span>
        </div>
      ) : report.earliestDay ? (
        <div className="usage-notice" role="status">
          <span>
            Event tracking active since <strong>{formatDayHuman(report.earliestDay)}</strong> —
            Club Activity Rollups reflect full historical data.
          </span>
          <span className="usage-notice__meta">
            Window:{' '}
            {report.window.startDay
              ? `${formatDayHuman(report.window.startDay)} – ${formatDayHuman(report.window.endDay)}`
              : `All time through ${formatDayHuman(report.window.endDay)}`}{' '}
            · Portal view: {audienceLabel}
          </span>
        </div>
      ) : (
        <div className="usage-notice" role="status">
          <strong>No events recorded yet — stats begin accumulating after deployment.</strong>
          <span>
            Club Activity Rollups below already reflect historical data from your existing club
            records.
          </span>
        </div>
      )}

      {/* Section 1: Member Portal & App Adoption */}
      <section className="usage-section" aria-labelledby="usage-portal-heading">
        <div className="usage-section__header">
          <h2 id="usage-portal-heading">Member Portal &amp; App Adoption</h2>
          <p>Showing {audienceLabel.toLowerCase()} activity (separate from public website visits).</p>
        </div>

        <div className="usage-kpi-grid usage-kpi-grid--portal">
          <article className="wsc-card usage-kpi-card">
            <div className="usage-kpi-card__top">
              <span className="usage-kpi-card__label">Portal Visits</span>
              <DeltaBadge metric={report.portal.visits} />
            </div>
            <div className="usage-kpi-card__value">
              {report.portal.visits.current.toLocaleString('en-GB')}
            </div>
            <p className="usage-kpi-card__detail">Deduplicated per browser or app session.</p>
          </article>

          <article className="wsc-card usage-kpi-card">
            <div className="usage-kpi-card__top">
              <span className="usage-kpi-card__label">Successful Logins</span>
              <DeltaBadge metric={report.portal.logins} />
            </div>
            <div className="usage-kpi-card__value">
              {report.portal.logins.current.toLocaleString('en-GB')}
            </div>
            <p className="usage-kpi-card__detail">Password sign-ins completed server-side.</p>
          </article>

          <article className="wsc-card usage-kpi-card">
            <div className="usage-kpi-card__top">
              <span className="usage-kpi-card__label">Login Friction</span>
              {report.portal.frictionAppliesToAudience && (
                <DeltaBadge metric={report.portal.loginFriction} />
              )}
            </div>
            <div className="usage-kpi-card__value">
              {report.portal.frictionAppliesToAudience
                ? report.portal.loginFriction.current.toLocaleString('en-GB')
                : '—'}
            </div>
            <p className="usage-kpi-card__detail">
              {report.portal.frictionAppliesToAudience
                ? `${report.portal.failedLogins} failed · ${report.portal.passwordResets} reset requests`
                : 'Unauthenticated attempts cannot be separated by role.'}
            </p>
          </article>

          <article className="wsc-card usage-kpi-card">
            <div className="usage-kpi-card__top">
              <span className="usage-kpi-card__label">App Installs</span>
              <DeltaBadge metric={report.portal.appInstalls} />
            </div>
            <div className="usage-kpi-card__value">
              {report.portal.appInstalls.current.toLocaleString('en-GB')}
            </div>
            <p className="usage-kpi-card__detail">
              {report.portal.installsIos} iOS · {report.portal.installsAndroid} Android
              {report.portal.installsOther > 0 ? ` · ${report.portal.installsOther} other` : ''}
            </p>
          </article>

          <article className="wsc-card usage-kpi-card">
            <div className="usage-kpi-card__top">
              <span className="usage-kpi-card__label">Offline Syncs</span>
              <DeltaBadge metric={report.portal.offlineSyncs} />
            </div>
            <div className="usage-kpi-card__value">
              {report.portal.offlineSyncs.current.toLocaleString('en-GB')}
            </div>
            <p className="usage-kpi-card__detail">Offline drafts flushed back online.</p>
          </article>
        </div>

        <UsageTrendChart
          title="Portal Visits vs Successful Logins"
          primaryLabel="Portal Visits"
          secondaryLabel="Successful Logins"
          series={report.portal.series}
          bucketMode={report.window.bucketMode}
        />

        <div className="usage-grid-3">
          <article className="wsc-card usage-panel">
            <h3 className="usage-panel__title">By Surface</h3>
            <p className="usage-panel__subtitle">Where portal sessions are opened from</p>
            <BreakdownList items={report.portal.surfaces} variant="clay" />
          </article>

          <article className="wsc-card usage-panel">
            <h3 className="usage-panel__title">By OS</h3>
            <p className="usage-panel__subtitle">Coarse device family</p>
            <BreakdownList items={report.portal.os} variant="sage" />
          </article>

          <article className="wsc-card usage-panel">
            <h3 className="usage-panel__title">Top Portal Sections</h3>
            <p className="usage-panel__subtitle">Views by core member area</p>
            <BreakdownList items={report.portal.sections} variant="gold" />
          </article>
        </div>

        <div className="usage-grid-2">
          <article className="wsc-card usage-panel">
            <h3 className="usage-panel__title">Resources, Video Guides &amp; Offline PWA</h3>
            <p className="usage-panel__subtitle">Feature adoption across guides and offline mode</p>
            <dl className="usage-stat-list">
              <div className="usage-stat-row">
                <dt>Role guide views</dt>
                <dd>{report.portal.resourcesAndOffline.guideViews.toLocaleString('en-GB')}</dd>
              </div>
              <div className="usage-stat-row">
                <dt>PDF opens</dt>
                <dd>{report.portal.resourcesAndOffline.pdfOpens.toLocaleString('en-GB')}</dd>
              </div>
              <div className="usage-stat-row">
                <dt>PDFs saved offline</dt>
                <dd>{report.portal.resourcesAndOffline.pdfPins.toLocaleString('en-GB')}</dd>
              </div>
              <div className="usage-stat-row">
                <dt>Video guide plays</dt>
                <dd>{report.portal.resourcesAndOffline.videoPlays.toLocaleString('en-GB')}</dd>
              </div>
              <div className="usage-stat-row">
                <dt>Offline shell opens</dt>
                <dd>{report.portal.resourcesAndOffline.offlineShellOpens.toLocaleString('en-GB')}</dd>
              </div>
              <div className="usage-stat-row">
                <dt>Offline drafts queued</dt>
                <dd>{report.portal.resourcesAndOffline.offlineDraftsQueued.toLocaleString('en-GB')}</dd>
              </div>
              <div className="usage-stat-row">
                <dt>Offline drafts synced</dt>
                <dd>{report.portal.resourcesAndOffline.offlineDraftsSynced.toLocaleString('en-GB')}</dd>
              </div>
              <div className="usage-stat-row">
                <dt>Install prompts accepted</dt>
                <dd>{report.portal.resourcesAndOffline.installPromptAccepted.toLocaleString('en-GB')}</dd>
              </div>
              <div className="usage-stat-row">
                <dt>Install prompts dismissed</dt>
                <dd>{report.portal.resourcesAndOffline.installPromptDismissed.toLocaleString('en-GB')}</dd>
              </div>
              <div className="usage-stat-row">
                <dt>Install banners dismissed</dt>
                <dd>{report.portal.resourcesAndOffline.installBannerDismissed.toLocaleString('en-GB')}</dd>
              </div>
            </dl>
          </article>

          <article className="wsc-card usage-panel">
            <h3 className="usage-panel__title">Club Activity Rollups</h3>
            <p className="usage-panel__subtitle">
              Live totals from existing club records (all history available)
            </p>
            <dl className="usage-stat-list">
              <div className="usage-stat-row">
                <dt>Roles claimed</dt>
                <dd>
                  <span>{report.portal.clubActivity.rolesClaimed.current.toLocaleString('en-GB')}</span>
                  <DeltaBadge metric={report.portal.clubActivity.rolesClaimed} />
                </dd>
              </div>
              <div className="usage-stat-row">
                <dt>Speeches logged</dt>
                <dd>
                  <span>{report.portal.clubActivity.speechesLogged.current.toLocaleString('en-GB')}</span>
                  <DeltaBadge metric={report.portal.clubActivity.speechesLogged} />
                </dd>
              </div>
              <div className="usage-stat-row">
                <dt>
                  Feedback &amp; evaluations
                </dt>
                <dd>
                  <span>{report.portal.clubActivity.feedbackGiven.current.toLocaleString('en-GB')}</span>
                  <DeltaBadge metric={report.portal.clubActivity.feedbackGiven} />
                </dd>
              </div>
              <div className="usage-stat-row">
                <dt>Public enquiries</dt>
                <dd>
                  <span>{report.portal.clubActivity.enquiries.current.toLocaleString('en-GB')}</span>
                  <DeltaBadge metric={report.portal.clubActivity.enquiries} />
                </dd>
              </div>
              <div className="usage-stat-row">
                <dt>Event signups</dt>
                <dd>
                  <span>{report.portal.clubActivity.signups.current.toLocaleString('en-GB')}</span>
                  <DeltaBadge metric={report.portal.clubActivity.signups} />
                </dd>
              </div>
            </dl>
            <p className="usage-kpi-card__detail">
              Feedback includes {report.portal.clubActivity.evaluationsSubmitted} written evaluations
              and {report.portal.clubActivity.audienceNotesSubmitted} audience notes.
            </p>
          </article>
        </div>
      </section>

      {/* Section 2: Public Website */}
      <section className="usage-section" aria-labelledby="usage-public-heading">
        <div className="usage-section__header">
          <h2 id="usage-public-heading">Public Website</h2>
          <p>Anonymous non-bot traffic across public club pages.</p>
        </div>

        <div className="usage-kpi-grid usage-kpi-grid--public">
          <article className="wsc-card usage-kpi-card">
            <div className="usage-kpi-card__top">
              <span className="usage-kpi-card__label">Public Visits</span>
              <DeltaBadge metric={report.publicSite.visits} />
            </div>
            <div className="usage-kpi-card__value">
              {report.publicSite.visits.current.toLocaleString('en-GB')}
            </div>
            <p className="usage-kpi-card__detail">Deduplicated per visitor browser session.</p>
          </article>

          <article className="wsc-card usage-kpi-card">
            <div className="usage-kpi-card__top">
              <span className="usage-kpi-card__label">Public Page Views</span>
              <DeltaBadge metric={report.publicSite.pageViews} />
            </div>
            <div className="usage-kpi-card__value">
              {report.publicSite.pageViews.current.toLocaleString('en-GB')}
            </div>
            <p className="usage-kpi-card__detail">Views across the 7 public club routes.</p>
          </article>

          <article className="wsc-card usage-kpi-card">
            <div className="usage-kpi-card__top">
              <span className="usage-kpi-card__label">Get Started &amp; Join</span>
              <DeltaBadge metric={report.publicSite.conversionPageViews} />
            </div>
            <div className="usage-kpi-card__value">
              {report.publicSite.conversionPageViews.current.toLocaleString('en-GB')}
            </div>
            <p className="usage-kpi-card__detail">Combined views on /get-started and /join.</p>
          </article>
        </div>

        <UsageTrendChart
          title="Public Visits vs Page Views"
          primaryLabel="Public Visits"
          secondaryLabel="Page Views"
          series={report.publicSite.series}
          bucketMode={report.window.bucketMode}
        />

        <div className="usage-grid-3">
          <article className="wsc-card usage-panel">
            <h3 className="usage-panel__title">Top Public Pages</h3>
            <p className="usage-panel__subtitle">Normalised route views</p>
            <BreakdownList items={report.publicSite.pages} variant="clay" />
          </article>

          <article className="wsc-card usage-panel">
            <h3 className="usage-panel__title">Access Surface &amp; OS</h3>
            <p className="usage-panel__subtitle">How prospective visitors open the site</p>
            <BreakdownList items={report.publicSite.surfaces} variant="sage" />
            <div className="usage-os-chips" aria-label="Public OS breakdown">
              {report.publicSite.os.map((item) => (
                <span key={item.key} className="usage-os-chip">
                  {item.label}: {item.count.toLocaleString('en-GB')} ({item.percent}%)
                </span>
              ))}
            </div>
          </article>

          <article className="wsc-card usage-panel">
            <h3 className="usage-panel__title">Referrer Category</h3>
            <p className="usage-panel__subtitle">Coarse source bucket (URLs discarded)</p>
            <BreakdownList items={report.publicSite.referrers} variant="gold" />
          </article>
        </div>
      </section>
    </div>
  )
}
