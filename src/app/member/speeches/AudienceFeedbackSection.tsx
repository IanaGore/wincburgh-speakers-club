'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { getPathwayLabel } from '@/lib/pathways'
import { formatBytes } from '@/lib/speech-uploads'
import { addAudienceNote, deleteAudienceNote } from './actions'
import { fmtDate, type ClubSpeechForAudienceItem } from './types'
import { usePwa } from '@/components/pwa/PwaProvider'
import { SUBMIT_TIMEOUT_MS, raceWithTimeout } from '@/lib/pwa/sync-engine'

function AudienceSpeechRow({ speech }: { speech: ClubSpeechForAudienceItem }) {
  const router = useRouter()
  const pwa = usePwa()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [suggestion, setSuggestion] = useState('')
  const [isAnonymous, setIsAnonymous] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const queuedNotes = (pwa?.pendingItems ?? []).filter(
    i => i.kind === 'audience_note' && i.speechId === speech.id,
  )
  const isOffline = pwa?.connectionStatus === 'offline'

  const hasClubMaterial = Boolean(
    speech.shared_material?.script_text ||
      speech.shared_material?.external_url ||
      speech.shared_attachments.length > 0,
  )

  async function queueDraft() {
    if (!pwa) return false
    await pwa.enqueueAudienceNote({
      speechId: speech.id,
      speechTitle: speech.title,
      speakerName: speech.speaker_name,
      payload: {
        note: note.trim(),
        suggestion: suggestion.trim() || null,
        is_anonymous: isAnonymous,
      },
    })
    setNote('')
    setSuggestion('')
    setIsAnonymous(false)
    setOpen(false)
    setSent('Saved to Pending Sync — will send automatically when signal returns')
    setTimeout(() => setSent(null), 5000)
    return true
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setSent(null)

    if (!note.trim()) {
      setError('Please share what worked well before sending.')
      return
    }

    const fd = new FormData()
    fd.set('speech_id', speech.id)
    fd.set('note', note)
    fd.set('suggestion', suggestion)
    if (isAnonymous) fd.set('is_anonymous', 'true')

    startTransition(async () => {
      if (pwa && typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueDraft()
        return
      }
      try {
        const res = await raceWithTimeout(addAudienceNote(fd), SUBMIT_TIMEOUT_MS)
        if (res?.error) {
          setError(res.error)
          return
        }
        setNote('')
        setSuggestion('')
        setIsAnonymous(false)
        setOpen(false)
        setSent('✓ Sent privately')
        router.refresh()
        setTimeout(() => setSent(null), 3500)
      } catch {
        const queued = await queueDraft()
        if (!queued) {
          setError('Could not send your note. Please try again.')
        }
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
    <article className="wsc-card audience-speech-card">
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
          {sent && (
            <span role="status" className="speech-feedback-form__saved">
              {sent}
            </span>
          )}
          {queuedNotes.length > 0 && pwa && (
            <button
              type="button"
              className="pwa-status-pill pwa-status-pill--pending"
              onClick={pwa.openPendingDrawer}
            >
              Pending sync ({queuedNotes.length})
            </button>
          )}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(o => !o)}
            className="wsc-btn wsc-btn-sm wsc-btn-ghost"
          >
            {open ? 'Cancel' : 'Leave encouragement note'}
          </button>
        </div>
      </div>

      {hasClubMaterial && (
        <div className="shared-material-box">
          <h4>Shared by {speech.speaker_name}</h4>
          {speech.shared_attachments.length > 0 && (
            <ul className="speech-file-list">
              {speech.shared_attachments.map(file => (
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
          {speech.shared_material?.external_url && (
            <p className="shared-material-box__link">
              <a
                href={speech.shared_material.external_url}
                target="_blank"
                rel="noopener noreferrer"
                className="speech-file-item__link"
              >
                {speech.shared_material.external_label || 'Open shared recording / link'} ↗
              </a>
            </p>
          )}
          {speech.shared_material?.script_text && (
            <details className="speech-subdetails" style={{ marginTop: '0.5rem' }}>
              <summary className="speech-subdetails__summary">Read shared script</summary>
              <pre className="shared-script-preview">{speech.shared_material.script_text}</pre>
            </details>
          )}
        </div>
      )}

      {/* Only the current member's OWN sent note(s) appear here — other members' notes are strictly private */}
      {speech.my_notes.length > 0 && (
        <div className="audience-my-notes">
          <p className="audience-my-notes__label">
            Your sent note{speech.my_notes.length === 1 ? '' : 's'} (only you and{' '}
            {speech.speaker_name} can read {speech.my_notes.length === 1 ? 'this' : 'these'}):
          </p>
          <ul className="speech-audience-list">
            {speech.my_notes.map(item => (
              <li key={item.id} className="speech-audience-list__item">
                <div className="speech-audience-list__row">
                  <div>
                    <p className="speech-audience-list__note">
                      <strong>What worked well:</strong> &ldquo;{item.note}&rdquo;
                    </p>
                    {item.suggestion && (
                      <p className="speech-audience-list__suggestion">
                        <strong>One suggestion:</strong> {item.suggestion}
                      </p>
                    )}
                    <span className="speech-audience-list__meta">
                      — {item.author_name} · {fmtDate(item.created_at)}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleDelete(item.id)}
                    aria-label={`Remove your note on ${speech.title}`}
                    className="speech-delete-btn"
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {open && (
        <form onSubmit={handleSubmit} className="audience-slip-form">
          <p className="audience-slip-form__privacy">
            Private note: only <strong>{speech.speaker_name}</strong> and you will see what you
            write here.
          </p>

          <div className="speech-edit-form__field">
            <label htmlFor={`audience-note-${speech.id}`} className="wsc-label">
              What worked well? <span aria-hidden="true">*</span>
            </label>
            <textarea
              id={`audience-note-${speech.id}`}
              rows={2}
              required
              maxLength={500}
              placeholder="e.g. Your opening story grabbed everyone's attention straight away."
              className="wsc-textarea speech-edit-form__textarea"
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </div>

          <div className="speech-edit-form__field">
            <label htmlFor={`audience-suggestion-${speech.id}`} className="wsc-label">
              One gentle suggestion (optional)
            </label>
            <textarea
              id={`audience-suggestion-${speech.id}`}
              rows={2}
              maxLength={500}
              placeholder="e.g. A quick pause before the punchline would make it land even harder."
              className="wsc-textarea speech-edit-form__textarea"
              value={suggestion}
              onChange={e => setSuggestion(e.target.value)}
            />
          </div>

          <label className="audience-slip-form__anon">
            <input
              type="checkbox"
              checked={isAnonymous}
              onChange={e => setIsAnonymous(e.target.checked)}
            />
            <span>Send anonymously (shown to {speech.speaker_name} as &ldquo;Club Member&rdquo;)</span>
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
              {isPending ? 'Sending…' : 'Send Note'}
            </button>
          </div>
        </form>
      )}
    </article>
  )
}

type MeetingGroup = {
  key: string
  heading: string
  sortDate: string
  speeches: ClubSpeechForAudienceItem[]
}

export default function AudienceFeedbackSection({
  speeches,
  todayIso,
}: {
  speeches: ClubSpeechForAudienceItem[]
  todayIso: string
}) {
  const groups = useMemo<MeetingGroup[]>(() => {
    const map = new Map<string, MeetingGroup>()
    for (const s of speeches) {
      const dateKey = s.meeting_date ?? s.speech_date ?? 'undated'
      const key = s.meeting_id ? `meeting-${s.meeting_id}` : `date-${dateKey}`
      const existing = map.get(key)
      if (existing) {
        existing.speeches.push(s)
      } else {
        let heading = 'Other recent speeches'
        if (dateKey !== 'undated') {
          if (dateKey === todayIso) {
            heading = `Tonight's Meeting — ${fmtDate(dateKey)}`
          } else if (dateKey > todayIso) {
            heading = `Upcoming — ${fmtDate(dateKey)}`
          } else {
            heading = fmtDate(dateKey)
          }
          if (s.meeting_theme) {
            heading = `${heading} · ${s.meeting_theme}`
          }
        }
        map.set(key, {
          key,
          heading,
          sortDate: dateKey === 'undated' ? '0000-00-00' : dateKey,
          speeches: [s],
        })
      }
    }

    const allGroups = Array.from(map.values())
    const todayGroups = allGroups
      .filter(g => g.sortDate === todayIso)
      .sort((a, b) => b.heading.localeCompare(a.heading))
    const pastGroups = allGroups
      .filter(g => g.sortDate !== todayIso && g.sortDate <= todayIso)
      .sort((a, b) => b.sortDate.localeCompare(a.sortDate))
    const upcomingGroups = allGroups
      .filter(g => g.sortDate > todayIso)
      .sort((a, b) => a.sortDate.localeCompare(b.sortDate))

    // Label the most recent past group as "Latest Meeting" when there's no meeting tonight
    if (todayGroups.length === 0 && pastGroups.length > 0 && pastGroups[0].sortDate !== '0000-00-00') {
      pastGroups[0].heading = `Latest Meeting — ${pastGroups[0].heading}`
    }

    return [...todayGroups, ...pastGroups, ...upcomingGroups]
  }, [speeches, todayIso])

  if (speeches.length === 0) {
    return (
      <div className="wsc-card speech-card__empty">
        No other club speeches are listed for recent or upcoming meetings yet.
      </div>
    )
  }

  return (
    <div className="audience-groups">
      {groups.map(group => (
        <section key={group.key} className="audience-group">
          <h3 className="audience-group__heading">{group.heading}</h3>
          <div className="speeches-list">
            {group.speeches.map(speech => (
              <AudienceSpeechRow key={speech.id} speech={speech} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
