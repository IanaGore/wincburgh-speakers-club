'use client'

import { useState } from 'react'
import {
  TIER_LABELS,
  getAppliedConfirmationLabel,
  getAppliedPurposeLabel,
  getPathwayLabel,
  type PathwaySummaryItem,
  type TrackProgressSummary,
} from '@/lib/pathways'
import { fmtShortDate, type RoleHistoryItem, type SpeechItem } from './types'

type RecordOfAchievementProps = {
  memberName: string
  speeches: SpeechItem[]
  pathwaySummary: PathwaySummaryItem[]
  trackProgress: TrackProgressSummary
  roleHistory: RoleHistoryItem[]
  todayIso: string
}

function classifyRole(roleName: string): string {
  const lower = roleName.toLowerCase()
  if (lower.startsWith('speech') || lower.startsWith('speaker')) return 'Prepared Speeches'
  if (lower.startsWith('evaluator')) return 'Evaluations'
  if (lower.includes('general evaluator')) return 'General Evaluator'
  if (lower.includes('topics')) return 'Topics Chair'
  if (lower.includes('chair')) return 'Chairperson'
  if (lower.includes('timekeeper')) return 'Timekeeper'
  return 'Other Roles'
}

function statusLabel(speech: SpeechItem): string {
  if (speech.status === 'passed' || speech.evaluation_outcome === 'passed') return 'Passed'
  if (speech.status === 'retry' || speech.evaluation_outcome === 'retry') return 'Try again'
  if (speech.status === 'planned') return 'Planned'
  return 'Delivered'
}

export default function RecordOfAchievement({
  memberName,
  speeches,
  pathwaySummary,
  trackProgress,
  roleHistory,
  todayIso,
}: RecordOfAchievementProps) {
  const [showAllRoles, setShowAllRoles] = useState(false)

  const deliveredSpeeches = speeches.filter(
    s =>
      s.status !== 'planned' &&
      (!s.speech_date || s.speech_date <= todayIso || Boolean(s.evaluated_at)),
  )

  const roleCounts = new Map<string, number>()
  for (const role of roleHistory) {
    const category = classifyRole(role.role_name)
    roleCounts.set(category, (roleCounts.get(category) ?? 0) + 1)
  }

  const foundation = pathwaySummary.filter(i => i.tier === 'foundation')
  const advanced = pathwaySummary.filter(i => i.tier === 'advanced')
  const diplomaMandatory = pathwaySummary.filter(
    i => i.tier === 'diploma' && i.diplomaGroup === 'mandatory',
  )
  const diplomaOptional = pathwaySummary.filter(
    i => i.tier === 'diploma' && i.diplomaGroup === 'optional',
  )
  const applied = pathwaySummary.filter(i => i.tier === 'applied')

  return (
    <>
      <section className="speeches-section no-print" aria-labelledby="record-heading">
        <div className="roa-header">
          <div>
            <h2 id="record-heading">Record of Achievement &amp; Role History</h2>
            <p className="speeches-section__hint" style={{ marginBottom: 0 }}>
              Printable ASC log of your completed speeches, Diploma and Applied Speaking progress,
              and meeting roles. Private rehearsal notes and private file uploads are never
              included.
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="wsc-btn wsc-btn-sm wsc-btn-primary"
          >
            Print Record of Achievement
          </button>
        </div>

        {/* 4-Track Progress Summary Grid */}
        <div className="roa-tracks-grid">
          <div className="wsc-card roa-track-card">
            <span className="roa-track-card__label">{TIER_LABELS.foundation}</span>
            <strong className="roa-track-card__num">
              {trackProgress.foundation.done} / {trackProgress.foundation.required}
            </strong>
            <span className="roa-track-card__meta">F1–F5</span>
          </div>
          <div className="wsc-card roa-track-card">
            <span className="roa-track-card__label">{TIER_LABELS.advanced}</span>
            <strong className="roa-track-card__num">
              {trackProgress.advanced.done} / {trackProgress.advanced.required}
            </strong>
            <span className="roa-track-card__meta">A1–A5</span>
          </div>
          <div className="wsc-card roa-track-card">
            <span className="roa-track-card__label">{TIER_LABELS.diploma}</span>
            <strong className="roa-track-card__num">
              {trackProgress.diploma.done} / {trackProgress.diploma.required}
            </strong>
            <span className="roa-track-card__meta">
              {trackProgress.diploma.mandatoryDone}/3 mandatory ·{' '}
              {Math.min(trackProgress.diploma.optionalDone, 2)}/2 optional
            </span>
          </div>
          <div className="wsc-card roa-track-card">
            <span className="roa-track-card__label">{TIER_LABELS.applied}</span>
            <strong className="roa-track-card__num">
              {trackProgress.applied.done} / {trackProgress.applied.required}
            </strong>
            <span className="roa-track-card__meta">AP1–AP6</span>
          </div>
        </div>

        <div className="wsc-card roa-card">
          <h3 className="roa-card__subheading">Meeting Role Counts</h3>
          <div className="roa-counts">
            {Array.from(roleCounts.entries()).length > 0 ? (
              Array.from(roleCounts.entries()).map(([category, count]) => (
                <div key={category} className="roa-count-pill">
                  <span className="roa-count-pill__num">{count}</span>
                  <span className="roa-count-pill__label">{category}</span>
                </div>
              ))
            ) : (
              <p className="speech-card__empty" style={{ width: '100%' }}>
                No meeting roles recorded yet.
              </p>
            )}
          </div>

          {roleHistory.length > 0 && (
            <div className="roa-roles-toggle">
              <button
                type="button"
                aria-expanded={showAllRoles}
                onClick={() => setShowAllRoles(s => !s)}
                className="wsc-btn wsc-btn-sm wsc-btn-ghost"
              >
                {showAllRoles
                  ? 'Hide chronological role log'
                  : `View chronological role log (${roleHistory.length})`}
              </button>

              {showAllRoles && (
                <ul className="roa-roles-list">
                  {roleHistory.map(role => (
                    <li key={role.id} className="roa-roles-list__item">
                      <span>
                        <strong>{role.role_name}</strong>
                        {role.theme ? ` · ${role.theme}` : ''}
                      </span>
                      <span className="speech-card__date">{fmtShortDate(role.meeting_date)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Printable ASC Record of Achievement (hidden on screen, visible on print) */}
      <section className="print-only roa-print" aria-label="Printable Record of Achievement">
        <header className="roa-print__header">
          <h1>Winchburgh Speakers Club — ASC Record of Achievement</h1>
          <p>
            <strong>Member:</strong> {memberName} · <strong>Printed:</strong>{' '}
            {fmtShortDate(todayIso)}
          </p>
          <p>
            <strong>Delivered Speeches:</strong> {deliveredSpeeches.length} ·{' '}
            <strong>Meeting Roles Held:</strong> {roleHistory.length}
          </p>
        </header>

        <h2>Foundation Certificate ({trackProgress.foundation.done} / 5)</h2>
        <table className="roa-print__table">
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Assignment</th>
              <th scope="col">Status</th>
              <th scope="col">Completed</th>
              <th scope="col">Speech Title</th>
            </tr>
          </thead>
          <tbody>
            {foundation.map(item => (
              <tr key={item.code}>
                <td>{item.code}</td>
                <td>{item.name}</td>
                <td>{item.completed ? 'Completed' : 'Pending'}</td>
                <td>{item.completedAt ? fmtShortDate(item.completedAt) : '—'}</td>
                <td>{item.primaryTitle ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2>ASC Certificate of Achievement ({trackProgress.advanced.done} / 5)</h2>
        <table className="roa-print__table">
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Assignment</th>
              <th scope="col">Status</th>
              <th scope="col">Completed</th>
              <th scope="col">Speech Title</th>
              <th scope="col">Attempts</th>
            </tr>
          </thead>
          <tbody>
            {advanced.map(item => (
              <tr key={item.code}>
                <td>{item.code}</td>
                <td>{item.name}</td>
                <td>
                  {item.completed
                    ? 'Passed'
                    : item.latestOutcome === 'retry'
                      ? 'Try again'
                      : 'Pending'}
                </td>
                <td>{item.completedAt ? fmtShortDate(item.completedAt) : '—'}</td>
                <td>{item.primaryTitle ?? '—'}</td>
                <td>{item.attemptCount}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2>
          Diploma in Public Speaking ({trackProgress.diploma.done} / 5 —{' '}
          {trackProgress.diploma.mandatoryDone}/3 mandatory,{' '}
          {Math.min(trackProgress.diploma.optionalDone, 2)}/2 optional)
        </h2>
        <table className="roa-print__table">
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Type</th>
              <th scope="col">Assignment</th>
              <th scope="col">Status</th>
              <th scope="col">Completed</th>
              <th scope="col">Speech Title</th>
            </tr>
          </thead>
          <tbody>
            {[...diplomaMandatory, ...diplomaOptional].map(item => (
              <tr key={item.code}>
                <td>{item.code}</td>
                <td>{item.diplomaGroup === 'mandatory' ? 'Mandatory' : 'Optional'}</td>
                <td>{item.name}</td>
                <td>
                  {item.completed
                    ? 'Passed'
                    : item.latestOutcome === 'retry'
                      ? 'Try again'
                      : 'Pending'}
                </td>
                <td>{item.completedAt ? fmtShortDate(item.completedAt) : '—'}</td>
                <td>{item.primaryTitle ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2>Certificate in Applied Public Speaking ({trackProgress.applied.done} / 6)</h2>
        <table className="roa-print__table">
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Purpose</th>
              <th scope="col">Audience Confirmation</th>
              <th scope="col">Completed</th>
              <th scope="col">Speech Title</th>
            </tr>
          </thead>
          <tbody>
            {applied.map(item => (
              <tr key={item.code}>
                <td>{item.code}</td>
                <td>{getAppliedPurposeLabel(item.primaryPurpose) ?? '—'}</td>
                <td>
                  {item.primaryConfirmation
                    ? getAppliedConfirmationLabel(item.primaryConfirmation)
                    : item.completed
                      ? 'Confirmed'
                      : 'Pending'}
                </td>
                <td>{item.completedAt ? fmtShortDate(item.completedAt) : '—'}</td>
                <td>{item.primaryTitle ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2>Delivered Speeches</h2>
        {deliveredSpeeches.length === 0 ? (
          <p>No delivered speeches recorded yet.</p>
        ) : (
          <table className="roa-print__table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Level</th>
                <th scope="col">Title</th>
                <th scope="col">Timing</th>
                <th scope="col">Evaluator</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {deliveredSpeeches.map(s => (
                <tr key={s.id}>
                  <td>{fmtShortDate(s.speech_date)}</td>
                  <td>{getPathwayLabel(s.pathway)}</td>
                  <td>{s.title}</td>
                  <td>{s.actual_length || s.target_length || '—'}</td>
                  <td>{s.evaluator_name || 'Unassigned'}</td>
                  <td>{statusLabel(s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h2>Meeting Role Summary</h2>
        {roleHistory.length === 0 ? (
          <p>No meeting roles recorded yet.</p>
        ) : (
          <table className="roa-print__table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Role</th>
                <th scope="col">Meeting Theme</th>
              </tr>
            </thead>
            <tbody>
              {roleHistory.map(r => (
                <tr key={r.id}>
                  <td>{fmtShortDate(r.meeting_date)}</td>
                  <td>{r.role_name}</td>
                  <td>{r.theme || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
