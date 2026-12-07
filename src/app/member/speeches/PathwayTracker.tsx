'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { PathwaySummaryItem } from '@/lib/pathways'
import { unmarkPathwayComplete, updatePathwayProgress } from './actions'
import { fmtDate } from './types'

interface PathwayTrackerProps {
  summary: PathwaySummaryItem[]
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
  const [showAttempts, setShowAttempts] = useState(false)
  const [title, setTitle] = useState(item.manualEntry?.speech_title ?? '')
  const [completedAt, setCompletedAt] = useState(item.manualEntry?.completed_at ?? '')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const hasManualCompletion = Boolean(item.manualEntry?.completed)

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
        <span className={`pathway-item__check${item.completed ? ' pathway-item__check--done' : ''}`}>
          {item.completed ? '✓' : ''}
        </span>
        <div className="pathway-item__text">
          <div className="pathway-item__title-row">
            <span className="pathway-item__code">{item.code}</span>
            <span className="pathway-item__name">{item.name}</span>
            {item.attemptCount > 0 && (
              <span className="wsc-tag">
                {item.attemptCount} {item.attemptCount === 1 ? 'speech' : 'speeches'}
              </span>
            )}
            {!item.completed && item.latestOutcome === 'retry' && (
              <span className="wsc-tag wsc-tag-gold">Try again</span>
            )}
          </div>
          {item.completed && (item.primaryTitle || item.completedAt) && (
            <span className="pathway-item__detail">
              {item.primaryTitle && `"${item.primaryTitle}"`}
              {item.primaryTitle && item.completedAt && ' · '}
              {item.completedAt && fmtDate(item.completedAt)}
            </span>
          )}
        </div>
      </div>

      <div className="pathway-item__right">
        {item.attemptCount > 0 && (
          <button
            type="button"
            className="pathway-item__mark-btn"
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
            className="pathway-item__mark-btn"
            onClick={openForm}
          >
            {showForm ? 'Cancel' : 'Mark pre-portal'}
          </button>
        ) : null}
      </div>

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
          <input
            type="text"
            maxLength={200}
            placeholder="Speech title (optional)"
            className="wsc-input pathway-item__form-input"
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
          <input
            type="date"
            className="wsc-input pathway-item__form-input"
            value={completedAt}
            onChange={e => setCompletedAt(e.target.value)}
          />
          <button
            type="submit"
            disabled={isPending}
            className="wsc-btn wsc-btn-primary wsc-btn-sm"
          >
            {isPending ? 'Saving…' : 'Confirm'}
          </button>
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

function PathwaySection({
  title,
  items,
}: {
  title: string
  items: PathwaySummaryItem[]
}) {
  const doneCount = items.filter(i => i.completed).length

  return (
    <div className="pathway-section">
      <div className="pathway-section__header">
        <span className="pathway-section__title">{title}</span>
        <span className="pathway-section__count">
          {doneCount} of {items.length}
        </span>
      </div>
      <div className="pathway-section__bar">
        <div
          className="pathway-section__bar-fill"
          style={{ width: `${(doneCount / items.length) * 100}%` }}
        />
      </div>
      <div className="pathway-section__items">
        {items.map(item => (
          <PathwayItemRow key={item.code} item={item} />
        ))}
      </div>
    </div>
  )
}

export default function PathwayTracker({ summary }: PathwayTrackerProps) {
  const foundation = summary.filter(i => i.tier === 'foundation')
  const advanced = summary.filter(i => i.tier === 'advanced')

  return (
    <section className="speeches-section no-print">
      <h2>ASC Pathway Progress</h2>
      <p className="speeches-section__hint">
        Track completed F1–F5 and A1–A5 levels. Adding a title or date to a pre-portal level also
        adds it to My Speeches above.
      </p>
      <div className="wsc-card pathway-tracker">
        <PathwaySection title="Foundation Certificate (F1–F5)" items={foundation} />
        <PathwaySection title="Certificate of Achievement (A1–A5)" items={advanced} />
      </div>
    </section>
  )
}
