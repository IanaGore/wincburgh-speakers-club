'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { getPathwayLabel } from '@/lib/pathways'
import { addAudienceNote, deleteAudienceNote } from './actions'
import { fmtDate, type ClubSpeechForAudienceItem } from './types'

function AudienceSpeechRow({ speech }: { speech: ClubSpeechForAudienceItem }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [isAnonymous, setIsAnonymous] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [isPending, startTransition] = useTransition()

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setSent(false)

    const fd = new FormData()
    fd.set('speech_id', speech.id)
    fd.set('note', note)
    if (isAnonymous) fd.set('is_anonymous', 'true')

    startTransition(async () => {
      try {
        const res = await addAudienceNote(fd)
        if (res?.error) {
          setError(res.error)
          return
        }
        setNote('')
        setIsAnonymous(false)
        setOpen(false)
        setSent(true)
        router.refresh()
        setTimeout(() => setSent(false), 3000)
      } catch {
        setError('Could not send feedback slip.')
      }
    })
  }

  function handleDelete(noteId: string) {
    const fd = new FormData()
    fd.set('note_id', noteId)
    startTransition(async () => {
      await deleteAudienceNote(fd)
      router.refresh()
    })
  }

  return (
    <div className="wsc-card audience-speech-card">
      <div className="speech-card">
        <div className="speech-card__body">
          <div className="speech-card__badges">
            {speech.pathway && (
              <span className="wsc-tag wsc-tag-gold">{getPathwayLabel(speech.pathway)}</span>
            )}
          </div>
          <h3 className="speech-card__title">
            {speech.title === 'Untitled Speech' ? 'Upcoming Club Speech' : speech.title}
          </h3>
          <p className="speech-card__speaker">
            <strong>Speaker:</strong> {speech.speaker_name} · {fmtDate(speech.speech_date)}
          </p>
          {speech.chair_intro && (
            <p className="speech-card__aim">{speech.chair_intro}</p>
          )}
        </div>

        <div className="speech-card__actions">
          {sent && <span className="speech-feedback-form__saved">✓ Sent</span>}
          <button
            type="button"
            onClick={() => setOpen(o => !o)}
            className="wsc-btn wsc-btn-sm wsc-btn-ghost"
          >
            {open ? 'Cancel' : 'Leave feedback slip'}
          </button>
        </div>
      </div>

      {speech.audience_notes.length > 0 && (
        <ul className="speech-audience-list" style={{ marginTop: '0.75rem' }}>
          {speech.audience_notes.map(item => (
            <li key={item.id} className="speech-audience-list__item">
              <div className="speech-audience-list__row">
                <div>
                  <p className="speech-audience-list__note">&ldquo;{item.note}&rdquo;</p>
                  <span className="speech-audience-list__meta">
                    — {item.author_name} · {fmtDate(item.created_at)}
                  </span>
                </div>
                {item.is_mine && (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleDelete(item.id)}
                    className="speech-delete-btn"
                  >
                    Remove
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <form onSubmit={handleSubmit} className="audience-slip-form">
          <div className="speech-edit-form__field">
            <label htmlFor={`audience-note-${speech.id}`} className="wsc-label">
              Quick note for {speech.speaker_name}
            </label>
            <textarea
              id={`audience-note-${speech.id}`}
              rows={2}
              required
              maxLength={500}
              placeholder="Share what landed well or one encouraging tip…"
              className="wsc-textarea speech-edit-form__textarea"
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </div>

          <label className="audience-slip-form__anon">
            <input
              type="checkbox"
              checked={isAnonymous}
              onChange={e => setIsAnonymous(e.target.checked)}
            />
            <span>Post anonymously (shown as &ldquo;Club Member&rdquo;)</span>
          </label>

          {error && (
            <p role="alert" className="speech-edit-form__alert">
              {error}
            </p>
          )}

          <div className="speech-edit-form__actions">
            <button
              type="submit"
              disabled={isPending}
              className="wsc-btn wsc-btn-sm wsc-btn-primary"
            >
              {isPending ? 'Sending…' : 'Send Feedback Slip'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

export default function AudienceFeedbackSection({
  speeches,
}: {
  speeches: ClubSpeechForAudienceItem[]
}) {
  if (speeches.length === 0) return null

  return (
    <section className="speeches-section no-print">
      <h2>Club Speeches — Audience Feedback Slips</h2>
      <p className="speeches-section__hint">
        Leave a quick encouraging note or observation for fellow speakers at recent or upcoming
        meetings.
      </p>
      <div className="speeches-list">
        {speeches.map(speech => (
          <AudienceSpeechRow key={speech.id} speech={speech} />
        ))}
      </div>
    </section>
  )
}
