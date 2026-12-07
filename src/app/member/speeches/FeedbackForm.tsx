'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveEvaluation } from './actions'
import { getFaro } from '@/lib/faro'
import { isAdvancedCode } from '@/lib/pathways'

type FeedbackFormProps = {
  speechId: string
  pathway?: string | null
  defaultStrengths?: string | null
  defaultImprovements?: string | null
  defaultNextFocus?: string | null
  defaultNotes?: string | null
  defaultOutcome?: string | null
}

export default function FeedbackForm({
  speechId,
  pathway,
  defaultStrengths,
  defaultImprovements,
  defaultNextFocus,
  defaultNotes,
  defaultOutcome,
}: FeedbackFormProps) {
  const router = useRouter()
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const showOutcome = isAdvancedCode(pathway)
  const prefillAdditionalNotes =
    defaultNotes && !defaultNotes.startsWith('Strengths (Continue):') ? defaultNotes : ''

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setSaved(false)

    const formData = new FormData(e.currentTarget)
    startTransition(async () => {
      try {
        const res = await saveEvaluation(formData)
        if (res?.error) {
          setError(res.error)
          return
        }
        getFaro()?.api.pushEvent('speech_submitted', { speechId })
        setSaved(true)
        router.refresh()
        setTimeout(() => setSaved(false), 3000)
      } catch {
        setError('Could not save evaluation. Please try again.')
      }
    })
  }

  return (
    <form onSubmit={handleSubmit} className="speech-feedback-form">
      <input type="hidden" name="speech_id" value={speechId} />

      <div className="speech-edit-form__field">
        <label htmlFor={`eval-strengths-${speechId}`} className="wsc-label">
          Strengths — What to Continue (E.E.C.)
        </label>
        <textarea
          id={`eval-strengths-${speechId}`}
          name="evaluation_strengths"
          defaultValue={defaultStrengths ?? ''}
          rows={3}
          maxLength={4000}
          placeholder="What did the speaker do well and what impact did it have on the audience?"
          className="wsc-textarea speech-edit-form__textarea"
        />
      </div>

      <div className="speech-edit-form__field">
        <label htmlFor={`eval-improvements-${speechId}`} className="wsc-label">
          2–3 Specific Improvements — What to Change
        </label>
        <textarea
          id={`eval-improvements-${speechId}`}
          name="evaluation_improvements"
          defaultValue={defaultImprovements ?? ''}
          rows={3}
          maxLength={4000}
          placeholder="Pick 2 or 3 specific points with examples of what 'better' looks like…"
          className="wsc-textarea speech-edit-form__textarea"
        />
      </div>

      <div className="speech-edit-form__grid">
        <div className="speech-edit-form__field">
          <label htmlFor={`eval-next-${speechId}`} className="wsc-label">
            Next-Level Focus
          </label>
          <input
            id={`eval-next-${speechId}`}
            type="text"
            name="evaluation_next_focus"
            defaultValue={defaultNextFocus ?? ''}
            maxLength={500}
            placeholder="e.g. F4 — purposeful gestures on transitions"
            className="wsc-input"
          />
        </div>

        {showOutcome && (
          <div className="speech-edit-form__field">
            <label htmlFor={`eval-outcome-${speechId}`} className="wsc-label">
              ASC Certificate Outcome (A-Level)
            </label>
            <select
              id={`eval-outcome-${speechId}`}
              name="evaluation_outcome"
              defaultValue={defaultOutcome ?? ''}
              className="wsc-input"
            >
              <option value="">Not yet assessed</option>
              <option value="passed">Passed — progress to next level</option>
              <option value="retry">Try again — repeat this level</option>
            </select>
          </div>
        )}
      </div>

      <div className="speech-edit-form__field">
        <label htmlFor={`eval-notes-${speechId}`} className="wsc-label">
          Additional Notes (Optional)
        </label>
        <textarea
          id={`eval-notes-${speechId}`}
          name="feedback_notes"
          defaultValue={prefillAdditionalNotes}
          rows={2}
          maxLength={4000}
          placeholder="Any extra encouragement or context for the speaker…"
          className="wsc-textarea speech-edit-form__textarea"
        />
      </div>

      {error && (
        <p role="alert" className="speech-edit-form__alert">
          {error}
        </p>
      )}

      <div className="speech-feedback-form__actions">
        <button
          type="submit"
          disabled={isPending}
          className="wsc-btn wsc-btn-primary wsc-btn-sm"
        >
          {isPending ? 'Saving…' : 'Save Evaluation'}
        </button>
        {saved && <span className="speech-feedback-form__saved">✓ Saved!</span>}
      </div>
    </form>
  )
}
