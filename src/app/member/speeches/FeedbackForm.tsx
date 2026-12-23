'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  APPLIED_CONFIRMATION_STATES,
  isAppliedCode,
  requiresEvaluatorPass,
} from '@/lib/pathways'
import { saveEvaluation } from './actions'
import { getFaro } from '@/lib/faro'
import { usePwa } from '@/components/pwa/PwaProvider'
import { SUBMIT_TIMEOUT_MS, raceWithTimeout } from '@/lib/pwa/sync-engine'

type FeedbackFormProps = {
  speechId: string
  speechTitle?: string
  speakerName?: string | null
  pathway?: string | null
  defaultStrengths?: string | null
  defaultImprovements?: string | null
  defaultNextFocus?: string | null
  defaultNotes?: string | null
  defaultOutcome?: string | null
  defaultAppliedConfirmed?: string | null
}

export default function FeedbackForm({
  speechId,
  speechTitle = 'Speech evaluation',
  speakerName = null,
  pathway,
  defaultStrengths,
  defaultImprovements,
  defaultNextFocus,
  defaultNotes,
  defaultOutcome,
  defaultAppliedConfirmed,
}: FeedbackFormProps) {
  const router = useRouter()
  const pwa = usePwa()
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const queuedEvals = (pwa?.pendingItems ?? []).filter(
    i => i.kind === 'evaluation' && i.speechId === speechId,
  )

  const showOutcome = requiresEvaluatorPass(pathway)
  const showAppliedConfirmed = isAppliedCode(pathway)

  function extractPayload(fd: FormData) {
    return {
      evaluation_strengths: String(fd.get('evaluation_strengths') ?? '').trim() || null,
      evaluation_improvements: String(fd.get('evaluation_improvements') ?? '').trim() || null,
      evaluation_next_focus: String(fd.get('evaluation_next_focus') ?? '').trim() || null,
      feedback_notes: String(fd.get('feedback_notes') ?? '').trim() || null,
      evaluation_outcome: String(fd.get('evaluation_outcome') ?? '').trim() || null,
      applied_audience_confirmed: String(fd.get('applied_audience_confirmed') ?? '').trim() || null,
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setSaved(null)

    const formData = new FormData(e.currentTarget)
    const payload = extractPayload(formData)

    startTransition(async () => {
      if (pwa && typeof navigator !== 'undefined' && !navigator.onLine) {
        if (
          !payload.evaluation_strengths &&
          !payload.evaluation_improvements &&
          !payload.evaluation_next_focus &&
          !payload.feedback_notes
        ) {
          setError('Please enter feedback before saving.')
          return
        }
        await pwa.enqueueEvaluation({ speechId, speechTitle, speakerName, payload })
        setSaved('Saved to Pending Sync — will send automatically when signal returns')
        setTimeout(() => setSaved(null), 5000)
        return
      }

      try {
        const res = await raceWithTimeout(saveEvaluation(formData), SUBMIT_TIMEOUT_MS)
        if (res?.error) {
          setError(res.error)
          return
        }
        getFaro()?.api.pushEvent('speech_submitted', { speechId })
        setSaved('✓ Saved privately for speaker')
        router.refresh()
        setTimeout(() => setSaved(null), 3500)
      } catch {
        if (pwa) {
          await pwa.enqueueEvaluation({ speechId, speechTitle, speakerName, payload })
          setSaved('Saved to Pending Sync — will send automatically when signal returns')
          setTimeout(() => setSaved(null), 5000)
          return
        }
        setError('Could not save evaluation. Please try again.')
      }
    })
  }

  return (
    <form onSubmit={handleSubmit} className="speech-feedback-form">
      <input type="hidden" name="speech_id" value={speechId} />

      <div className="speech-edit-form__field">
        <label htmlFor={`eval-strengths-${speechId}`} className="wsc-label">
          What worked well? (Continue)
        </label>
        <textarea
          id={`eval-strengths-${speechId}`}
          name="evaluation_strengths"
          defaultValue={defaultStrengths ?? ''}
          rows={3}
          maxLength={4000}
          placeholder="Share what landed well and what effect it had on the audience…"
          className="wsc-textarea speech-edit-form__textarea"
        />
      </div>

      <div className="speech-edit-form__field">
        <label htmlFor={`eval-improvements-${speechId}`} className="wsc-label">
          2–3 specific suggestions to try next (Change)
        </label>
        <textarea
          id={`eval-improvements-${speechId}`}
          name="evaluation_improvements"
          defaultValue={defaultImprovements ?? ''}
          rows={3}
          maxLength={4000}
          placeholder="Pick 2 or 3 practical ideas with examples of what 'even better' could look like…"
          className="wsc-textarea speech-edit-form__textarea"
        />
      </div>

      <div className="speech-edit-form__grid">
        <div className="speech-edit-form__field">
          <label htmlFor={`eval-next-${speechId}`} className="wsc-label">
            Focus for their next speech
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
              Evaluation Outcome (Achievement / Diploma)
            </label>
            <select
              id={`eval-outcome-${speechId}`}
              name="evaluation_outcome"
              defaultValue={defaultOutcome ?? ''}
              className="wsc-input"
            >
              <option value="">Not yet assessed</option>
              <option value="passed">Passed — ready to move on</option>
              <option value="retry">Try again — repeat this assignment</option>
            </select>
          </div>
        )}

        {showAppliedConfirmed && (
          <div className="speech-edit-form__field">
            <label htmlFor={`eval-applied-${speechId}`} className="wsc-label">
              Audience Confirmation (Show of hands)
            </label>
            <select
              id={`eval-applied-${speechId}`}
              name="applied_audience_confirmed"
              defaultValue={defaultAppliedConfirmed ?? 'pending'}
              className="wsc-input"
            >
              {APPLIED_CONFIRMATION_STATES.map(s => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="speech-edit-form__field">
        <label htmlFor={`eval-notes-${speechId}`} className="wsc-label">
          Additional Encouragement or Notes (Optional)
        </label>
        <textarea
          id={`eval-notes-${speechId}`}
          name="feedback_notes"
          defaultValue={defaultNotes ?? ''}
          rows={2}
          maxLength={4000}
          placeholder="Any extra context for the speaker (only you and the speaker can read this)…"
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
          {isPending ? 'Saving…' : 'Save Private Evaluation'}
        </button>
        {queuedEvals.length > 0 && pwa && (
          <button
            type="button"
            className="pwa-status-pill pwa-status-pill--pending"
            onClick={pwa.openPendingDrawer}
          >
            Pending sync ({queuedEvals.length})
          </button>
        )}
        {saved && (
          <span role="status" className="speech-feedback-form__saved">
            {saved}
          </span>
        )}
      </div>
    </form>
  )
}
