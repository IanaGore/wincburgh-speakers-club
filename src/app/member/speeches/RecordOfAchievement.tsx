'use client'

import { useState } from 'react'
import { getPathwayLabel, type PathwaySummaryItem } from '@/lib/pathways'
import { fmtShortDate, type RoleHistoryItem, type SpeechItem } from './types'

type RecordOfAchievementProps = {
  memberName: string
  speeches: SpeechItem[]
  pathwaySummary: PathwaySummaryItem[]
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

  return (
    <>
      <section className="speeches-section no-print">
        <div className="roa-header">
          <div>
            <h2>Record of Achievement &amp; Role History</h2>
            <p className="speeches-section__hint" style={{ marginBottom: 0 }}>
              Printable ASC log of your completed speeches, pathway levels, and meeting roles
              (excludes private notes).
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="wsc-btn wsc-btn-sm wsc-btn-ghost-light"
          >
            Print Record of Achievement
          </button>
        </div>

        <div className="wsc-card roa-card" style={{ marginTop: '1rem' }}>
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

        <h2>ASC Pathway Milestones</h2>
        <table className="roa-print__table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Assignment</th>
              <th>Status</th>
              <th>Completed Date</th>
              <th>Speech Title</th>
              <th>Attempts</th>
            </tr>
          </thead>
          <tbody>
            {pathwaySummary.map(item => (
              <tr key={item.code}>
                <td>{item.code}</td>
                <td>{item.name}</td>
                <td>{item.completed ? 'Completed' : item.latestOutcome === 'retry' ? 'Retry' : 'Pending'}</td>
                <td>{item.completedAt ? fmtShortDate(item.completedAt) : '—'}</td>
                <td>{item.primaryTitle ?? '—'}</td>
                <td>{item.attemptCount}</td>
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
                <th>Date</th>
                <th>Level</th>
                <th>Title</th>
                <th>Timing</th>
                <th>Evaluator</th>
                <th>Status</th>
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
                <th>Date</th>
                <th>Role</th>
                <th>Meeting Theme</th>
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
