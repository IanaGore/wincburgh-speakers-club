'use client'

import { useState } from 'react'
import { PATHWAY_DETAILS, getPathwayLabel, normalizePathwayCode } from '@/lib/pathways'
import FeedbackForm from './FeedbackForm'
import { fmtDate, type EvaluationSpeechItem } from './types'

export default function EvaluationCard({ speech }: { speech: EvaluationSpeechItem }) {
  const [showCriteria, setShowCriteria] = useState(false)
  const code = normalizePathwayCode(speech.pathway)
  const detail = code ? PATHWAY_DETAILS[code] : null

  return (
    <article className="wsc-card speech-card--eval-border speech-card--eval-padded">
      <div className="speech-card">
        <div className="speech-card__body">
          <div className="speech-card__badges">
            {speech.pathway && (
              <span className="wsc-tag wsc-tag-gold">{getPathwayLabel(speech.pathway)}</span>
            )}
            {speech.evaluated_at && (
              <span className="wsc-tag wsc-tag-sage">Evaluated</span>
            )}
          </div>
          <h3 className="speech-card__title">{speech.title}</h3>
          <p className="speech-card__speaker">
            <strong>Speaker:</strong> {speech.speaker_name}
            {speech.target_length ? ` · Target: ${speech.target_length}` : ''}
          </p>
          {speech.chair_intro && (
            <p className="speech-card__aim">
              <strong>Speaker&apos;s Aim:</strong> {speech.chair_intro}
            </p>
          )}
        </div>
        <span className="speech-card__date">{fmtDate(speech.speech_date)}</span>
      </div>

      <div className="speech-eval-guide">
        <button
          type="button"
          onClick={() => setShowCriteria(s => !s)}
          className="speech-eval-guide__toggle"
        >
          {showCriteria ? '▾ Hide ASC criteria & E.E.C. guide' : '▸ View ASC criteria & E.E.C. guide'}
        </button>

        {showCriteria && (
          <div className="speech-eval-guide__box">
            {detail ? (
              <>
                <p className="speech-eval-guide__aim">
                  <strong>{detail.code} Aim:</strong> {detail.aim}
                </p>
                <ul className="speech-eval-guide__list">
                  {detail.criteria.map(criterion => (
                    <li key={criterion}>{criterion}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="speech-eval-guide__aim">
                Focus on clarity of core message, construction (opening, body, close), vocal impact,
                and audience connection.
              </p>
            )}
            <p className="speech-eval-guide__eec">
              <strong>E.E.C. Reminder:</strong> Evaluate, Effect, Continue or Change — balance praise
              with 2–3 specific, actionable improvements, and name what to carry into the next speech.
            </p>
          </div>
        )}
      </div>

      <FeedbackForm
        speechId={speech.id}
        pathway={speech.pathway}
        defaultStrengths={speech.evaluation_strengths}
        defaultImprovements={speech.evaluation_improvements}
        defaultNextFocus={speech.evaluation_next_focus}
        defaultNotes={speech.feedback_notes}
        defaultOutcome={speech.evaluation_outcome}
      />
    </article>
  )
}
