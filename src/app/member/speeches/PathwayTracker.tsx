'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  TIER_LABELS,
  getAppliedConfirmationLabel,
  getAppliedPurposeLabel,
  type PathwaySummaryItem,
  type PathwayTier,
  type TrackProgressSummary,
} from '@/lib/pathways'
import { unmarkPathwayComplete, updatePathwayProgress } from './actions'
import { fmtDate } from './types'

interface PathwayTrackerProps {
  summary: PathwaySummaryItem[]
  trackProgress: TrackProgressSummary
}

function outcomeLabel(status: string): string {
  if (status === 'passed') return 'Passed'
  if (status === 'retry') return 'Try again'
  if (status === 'planned') return 'Planned'
  return 'Delivered'
}

function PathwayItemRow({ item }: { item: PathwaySummaryItem }) {
  const router = useRouter()
  const [showForm, setShowForm] = useState(false)
  const [showGuide, setShowGuide] = useState(false)
  const [showAttempts, setShowAttempts] = useState(false)
  const [title, setTitle] = useState(item.manualEntry?.speech_title ?? '')
  const [completedAt, setCompletedAt] = useState(item.manualEntry?.completed_at ?? '')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const hasManualCompletion = Boolean(item.manualEntry?.completed)
  const purposeLabel = getAppliedPurposeLabel(item.primaryPurpose)

  function openForm() {
    setTitle(item.manualEntry?.speech_title ?? item.primaryTitle ?? '')
    setCompletedAt(item.manualEntry?.completed_at ?? item.completedAt ?? '')
    setError(null)
    setShowForm(s => !s)
  }

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)

    const fd = new FormData()
    fd.set('pathwayCode', item.code)
    fd.set('speechTitle', title)
    fd.set('completedAt', completedAt)

    startTransition(async () => {
      try {
        const res = await updatePathwayProgress(fd)
        if (res?.error) {
          setError(res.error)
          return
        }
        setShowForm(false)
        router.refresh()
      } catch {
        setError('Could not update pathway progress.')
      }
    })
  }

  function handleUndo() {
    const fd = new FormData()
    fd.set('pathwayCode', item.code)
    startTransition(async () => {
      await unmarkPathwayComplete(fd)
      router.refresh()
    })
  }

  return (
    <div className={`pathway-item${item.completed ? ' pathway-item--done' : ''}`}>
      <div className="pathway-item__left">
        <span
          className={`pathway-item__check${item.completed ? ' pathway-item__check--done' : ''}`}
          aria-hidden="true"
        >
          {item.completed ? '✓' : ''}
        </span>
        <div className="pathway-item__text">
          <div className="pathway-item__title-row">
            <span className="pathway-item__code">{item.code}</span>
            <span className="pathway-item__name">{item.name}</span>
            <span className="visually-hidden">
              {item.completed ? ' (completed)' : ' (not yet completed)'}
            </span>
            {item.attemptCount > 0 && (
              <span className="wsc-tag">
                {item.attemptCount} {item.attemptCount === 1 ? 'speech' : 'speeches'}
              </span>
            )}
            {!item.completed && item.latestOutcome === 'retry' && (
              <span className="wsc-tag wsc-tag-gold">Try again</span>
            )}
            {item.requiresAudienceConfirmation && purposeLabel && (
              <span className="wsc-tag wsc-tag-clay">{purposeLabel}</span>
            )}
            {item.requiresAudienceConfirmation && item.primaryConfirmation && (
              <span
                className={`wsc-tag ${
                  item.primaryConfirmation === 'confirmed' ? 'wsc-tag-sage' : 'wsc-tag-gold'
                }`}
              >
                {getAppliedConfirmationLabel(item.primaryConfirmation)}
              </span>
            )}
          </div>
          {item.completed && (item.primaryTitle || item.completedAt) && (
            <span className="pathway-item__detail">
              {item.primaryTitle && `"${item.primaryTitle}"`}
              {item.primaryTitle && item.completedAt && ' · '}
              {item.completedAt && fmtDate(item.completedAt)}
            </span>
          )}
          {!item.completed && (
            <span className="pathway-item__aim">{item.aim}</span>
          )}
        </div>
      </div>

      <div className="pathway-item__right">
        <button
          type="button"
          className="pathway-item__mark-btn"
          aria-expanded={showGuide}
          onClick={() => setShowGuide(g => !g)}
        >
          {showGuide ? 'Hide guide' : 'What to focus on'}
        </button>

        {item.attemptCount > 0 && (
          <button
            type="button"
            className="pathway-item__mark-btn"
            aria-expanded={showAttempts}
            onClick={() => setShowAttempts(a => !a)}
          >
            {showAttempts ? 'Hide attempts' : `Attempts (${item.attemptCount})`}
          </button>
        )}

        {hasManualCompletion ? (
          <>
            <button
              type="button"
              className="pathway-item__mark-btn"
              onClick={openForm}
            >
              {showForm ? 'Cancel' : 'Edit'}
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={handleUndo}
              className="pathway-item__undo"
            >
              Undo
            </button>
          </>
        ) : !item.completed ? (
          <button
            type="button"
            className="pathway-item__mark-btn pathway-item__mark-btn--prior"
            onClick={openForm}
          >
            {showForm ? 'Cancel' : 'Already completed before joining?'}
          </button>
        ) : null}
      </div>

      {showGuide && (
        <div className="pathway-item__guide">
          <p>
            <strong>Aim:</strong> {item.aim}
          </p>
          <ul>
            {item.criteria.map(criterion => (
              <li key={criterion}>{criterion}</li>
            ))}
          </ul>
          {item.requiresPass && (
            <p className="pathway-item__rule">
              Your evaluator marks this speech as <strong>Passed</strong> or{' '}
              <strong>Try again</strong>. You can attempt it as many times as you need.
            </p>
          )}
          {item.requiresAudienceConfirmation && (
            <p className="pathway-item__rule">
              Before you speak, state your purpose and objective. Afterwards, record whether the
              audience confirmed it (by show of hands or vote).
            </p>
          )}
        </div>
      )}

      {showAttempts && item.attempts.length > 0 && (
        <ul className="pathway-item__attempts">
          {item.attempts.map(attempt => (
            <li key={attempt.id} className="pathway-item__attempt-row">
              <span>{attempt.title}</span>
              <span className="pathway-item__attempt-meta">
                {attempt.speech_date ? fmtDate(attempt.speech_date) : 'No date'} ·{' '}
                {outcomeLabel(attempt.effectiveStatus)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {showForm && (
        <form onSubmit={handleSave} className="pathway-item__form">
          <p className="pathway-item__form-intro">
            Record {item.code} as already completed before you started using this website. Both
            fields below are optional.
          </p>
          <div className="pathway-item__form-fields">
            <div className="speeches-form__field">
              <label htmlFor={`prior-title-${item.code}`} className="wsc-label">
                Speech title (optional)
              </label>
              <input
                id={`prior-title-${item.code}`}
                type="text"
                maxLength={200}
                placeholder="e.g. My first club speech"
                className="wsc-input pathway-item__form-input"
                value={title}
                onChange={e => setTitle(e.target.value)}
              />
            </div>
            <div className="speeches-form__field">
              <label htmlFor={`prior-date-${item.code}`} className="wsc-label">
                Approximate date (optional)
              </label>
              <input
                id={`prior-date-${item.code}`}
                type="date"
                className="wsc-input pathway-item__form-input"
                value={completedAt}
                onChange={e => setCompletedAt(e.target.value)}
              />
            </div>
          </div>
          <div className="pathway-item__form-actions">
            <button
              type="submit"
              disabled={isPending}
              className="wsc-btn wsc-btn-primary wsc-btn-sm"
            >
              {isPending ? 'Saving…' : 'Save completed speech'}
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => setShowForm(false)}
              className="wsc-btn wsc-btn-ghost wsc-btn-sm"
            >
              Cancel
            </button>
          </div>
          {error && (
            <p role="alert" className="speech-edit-form__alert" style={{ width: '100%' }}>
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  )
}

function PathwayAccordion({
  tier,
  subtitle,
  doneCount,
  requiredCount,
  completed,
  defaultOpen,
  children,
}: {
  tier: PathwayTier
  subtitle: string
  doneCount: number
  requiredCount: number
  completed: boolean
  defaultOpen: boolean
  children: React.ReactNode
}) {
  const pct =
    requiredCount > 0 ? Math.min(100, Math.round((doneCount / requiredCount) * 100)) : 0

  return (
    <details className="wsc-card pathway-accordion" open={defaultOpen}>
      <summary className="pathway-accordion__summary">
        <span className="pathway-accordion__main">
          <span className="pathway-accordion__title">{TIER_LABELS[tier]}</span>
          <span className="pathway-accordion__sub">{subtitle}</span>
        </span>
        <span className="pathway-accordion__right">
          <span className={`wsc-tag ${completed ? 'wsc-tag-sage' : 'wsc-tag-clay'}`}>
            {doneCount} of {requiredCount}
          </span>
          <span className="pathway-section__bar" aria-hidden="true">
            <span
              className="pathway-section__bar-fill"
              style={{ width: `${pct}%` }}
            />
          </span>
        </span>
      </summary>
      <div className="pathway-accordion__body">{children}</div>
    </details>
  )
}

export default function PathwayTracker({
  summary,
  trackProgress,
}: PathwayTrackerProps) {
  const foundation = summary.filter(i => i.tier === 'foundation')
  const advanced = summary.filter(i => i.tier === 'advanced')
  const diplomaMandatory = summary.filter(
    i => i.tier === 'diploma' && i.diplomaGroup === 'mandatory',
  )
  const diplomaOptional = summary.filter(
    i => i.tier === 'diploma' && i.diplomaGroup === 'optional',
  )
  const applied = summary.filter(i => i.tier === 'applied')

  return (
    <section className="speeches-section no-print" aria-labelledby="progress-heading">
      <h2 id="progress-heading">ASC Speaking Pathways</h2>
      <p className="speeches-section__hint">
        Your current pathway is open below. Select any other pathway to explore it or record
        speeches you completed before joining this site.
      </p>

      <div className="pathway-accordion-list">
        {/* 1. Foundation */}
        <PathwayAccordion
          tier="foundation"
          subtitle="Core speaking skills (F1–F5). Progresses as soon as you deliver each speech."
          doneCount={trackProgress.foundation.done}
          requiredCount={trackProgress.foundation.required}
          completed={trackProgress.foundation.completed}
          defaultOpen={trackProgress.activeTier === 'foundation'}
        >
          <div className="pathway-section__items">
            {foundation.map(item => (
              <PathwayItemRow key={item.code} item={item} />
            ))}
          </div>
        </PathwayAccordion>

        {/* 2. Certificate of Achievement */}
        <PathwayAccordion
          tier="advanced"
          subtitle="Storytelling, creativity & stagecraft (A1–A5). Evaluator marks Pass or Try again."
          doneCount={trackProgress.advanced.done}
          requiredCount={trackProgress.advanced.required}
          completed={trackProgress.advanced.completed}
          defaultOpen={trackProgress.activeTier === 'advanced'}
        >
          <div className="pathway-section__items">
            {advanced.map(item => (
              <PathwayItemRow key={item.code} item={item} />
            ))}
          </div>
        </PathwayAccordion>

        {/* 3. Diploma in Public Speaking */}
        <PathwayAccordion
          tier="diploma"
          subtitle={`3 mandatory (${trackProgress.diploma.mandatoryDone}/3) + any 2 of 4 optional (${Math.min(trackProgress.diploma.optionalDone, 2)}/2). Evaluator marks Pass or Try again.`}
          doneCount={trackProgress.diploma.done}
          requiredCount={trackProgress.diploma.required}
          completed={trackProgress.diploma.completed}
          defaultOpen={trackProgress.activeTier === 'diploma'}
        >
          <div className="pathway-subsection">
            <div className="pathway-subsection__head">
              <span className="pathway-subsection__title">
                Mandatory Assignments (complete all 3)
              </span>
              <span className="pathway-section__count">
                {trackProgress.diploma.mandatoryDone} of 3 completed
              </span>
            </div>
            <div className="pathway-section__items">
              {diplomaMandatory.map(item => (
                <PathwayItemRow key={item.code} item={item} />
              ))}
            </div>
          </div>

          <div className="pathway-subsection">
            <div className="pathway-subsection__head">
              <span className="pathway-subsection__title">
                Optional Assignments (choose any 2 of 4)
              </span>
              <span className="pathway-section__count">
                {Math.min(trackProgress.diploma.optionalDone, 2)} of 2 required completed
                {trackProgress.diploma.optionalDone > 2
                  ? ` (${trackProgress.diploma.optionalDone} total)`
                  : ''}
              </span>
            </div>
            <div className="pathway-section__items">
              {diplomaOptional.map(item => (
                <PathwayItemRow key={item.code} item={item} />
              ))}
            </div>
          </div>
        </PathwayAccordion>

        {/* 4. Applied Public Speaking */}
        <PathwayAccordion
          tier="applied"
          subtitle="6 purposeful speeches (AP1–AP6). Confirmed when the audience agrees your goal was met."
          doneCount={trackProgress.applied.done}
          requiredCount={trackProgress.applied.required}
          completed={trackProgress.applied.completed}
          defaultOpen={trackProgress.activeTier === 'applied'}
        >
          <div className="pathway-section__items">
            {applied.map(item => (
              <PathwayItemRow key={item.code} item={item} />
            ))}
          </div>
        </PathwayAccordion>
      </div>
    </section>
  )
}
