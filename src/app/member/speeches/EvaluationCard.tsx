'use client'

import { useState } from 'react'
import {
  PATHWAY_DETAILS,
  getAppliedPurposeLabel,
  getPathwayLabel,
  normalizePathwayCode,
} from '@/lib/pathways'
import { formatBytes } from '@/lib/speech-uploads'
import FeedbackForm from './FeedbackForm'
import { fmtDate, type EvaluationSpeechItem } from './types'
import { usePwa } from '@/components/pwa/PwaProvider'

export default function EvaluationCard({ speech }: { speech: EvaluationSpeechItem }) {
  const [showCriteria, setShowCriteria] = useState(false)
  const pwa = usePwa()
  const isOffline = pwa?.connectionStatus === 'offline'
  const code = normalizePathwayCode(speech.pathway)
  const detail = code ? PATHWAY_DETAILS[code] : null
  const purposeLabel = getAppliedPurposeLabel(speech.applied_purpose)
  const hasSharedMaterial = Boolean(
    speech.material?.script_text ||
      speech.material?.external_url ||
      speech.attachments.length > 0,
  )

  return (
    <article className="wsc-card speech-card--eval-border speech-card--eval-padded">
      <div className="speech-card">
        <div className="speech-card__body">
          <div className="speech-card__badges">
            {speech.pathway && (
              <span className="wsc-tag wsc-tag-gold">{getPathwayLabel(speech.pathway)}</span>
            )}
            {purposeLabel && (
              <span className="wsc-tag wsc-tag-clay">{purposeLabel}</span>
            )}
            {speech.evaluation ? (
              <span className="wsc-tag wsc-tag-sage">Evaluation saved</span>
            ) : (
              <span className="wsc-tag wsc-tag-gold">Awaiting evaluation</span>
            )}
          </div>
          <h3 className="speech-card__title">{speech.title}</h3>
          <p className="speech-card__speaker">
            <strong>Speaker:</strong> {speech.speaker_name}
            {speech.target_length ? ` · Planned: ${speech.target_length}` : ''}
          </p>
          {speech.applied_objective && (
            <p className="speech-card__aim">
              <strong>Speaker&apos;s Objective:</strong> {speech.applied_objective}
            </p>
          )}
          {speech.chair_intro && (
            <p className="speech-card__aim">
              <strong>Intro / Aim:</strong> {speech.chair_intro}
            </p>
          )}
        </div>
        <span className="speech-card__date">{fmtDate(speech.speech_date)}</span>
      </div>

      {/* Shared speaker material (only returned by RLS if speaker opted into evaluator or club sharing) */}
      {hasSharedMaterial && (
        <div className="shared-material-box">
          <h4>Speaker&apos;s Shared Speech Material</h4>
          {speech.attachments.length > 0 && (
            <ul className="speech-file-list">
              {speech.attachments.map(file => (
                <li key={file.id} className="speech-file-item">
                  <div className="speech-file-item__meta">
                    <a
                      href={`/api/speeches/attachments/${file.id}`}
                      className="speech-file-item__link"
                    >
                      Download {file.file_name}
                    </a>
                    <span className="speech-file-item__size">{formatBytes(file.size_bytes)}</span>
                    {isOffline && (
                      <span className="pwa-inline-badge">Available online</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {speech.material?.external_url && (
            <p className="shared-material-box__link">
              <a
                href={speech.material.external_url}
                target="_blank"
                rel="noopener noreferrer"
                className="speech-file-item__link"
              >
                {speech.material.external_label || 'Open shared recording / link'} ↗
              </a>
            </p>
          )}
          {speech.material?.script_text && (
            <details className="speech-subdetails" style={{ marginTop: '0.5rem' }}>
              <summary className="speech-subdetails__summary">Read shared script text</summary>
              <pre className="shared-script-preview">{speech.material.script_text}</pre>
            </details>
          )}
        </div>
      )}

      <div className="speech-eval-guide">
        <button
          type="button"
          aria-expanded={showCriteria}
          onClick={() => setShowCriteria(s => !s)}
          className="speech-eval-guide__toggle"
        >
          {showCriteria
            ? '▾ Hide evaluation guide & criteria'
            : '▸ Show evaluation guide & criteria'}
        </button>

        {showCriteria && (
          <div className="speech-eval-guide__box">
            {detail ? (
              <>
                <p className="speech-eval-guide__aim">
                  <strong>{detail.code} Goal:</strong> {detail.aim}
                </p>
                <ul className="speech-eval-guide__list">
                  {detail.criteria.map(criterion => (
                    <li key={criterion}>{criterion}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="speech-eval-guide__aim">
                Focus on clarity of message, opening/body/close structure, voice, and connection
                with the audience.
              </p>
            )}
            <p className="speech-eval-guide__eec">
              <strong>Simple E.E.C. guide</strong> (Evaluate, Effect, Continue or Change): point
              out what worked well and why it mattered, then offer 2–3 specific, encouraging ideas
              for next time.
            </p>
          </div>
        )}
      </div>

      <FeedbackForm
        speechId={speech.id}
        speechTitle={speech.title}
        speakerName={speech.speaker_name}
        pathway={speech.pathway}
        defaultStrengths={speech.evaluation?.strengths}
        defaultImprovements={speech.evaluation?.improvements}
        defaultNextFocus={speech.evaluation?.next_focus}
        defaultNotes={speech.evaluation?.additional_notes}
        defaultOutcome={speech.evaluation?.outcome ?? speech.evaluation_outcome}
        defaultAppliedConfirmed={speech.applied_audience_confirmed}
      />
    </article>
  )
}
