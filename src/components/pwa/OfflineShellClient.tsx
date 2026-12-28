'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Calendar,
  CloudOff,
  Copy,
  Mic,
  RefreshCw,
  Shield,
  Wifi,
} from 'lucide-react'
import { getOfflineDb } from '@/lib/pwa/offline-db'
import { listPinnedPdfUrls } from '@/lib/pwa/pinned-pdfs'
import { flushOutbox, formatLastSynced } from '@/lib/pwa/sync-engine'
import { formatMeetingAgendaText } from '@/lib/agenda-format'
import { bufferOfflineUsageEvents, flushOfflineUsageBuffer } from '@/lib/usage/client'
import type {
  AudienceNotePayload,
  EvaluationPayload,
  OfflineClubSpeech,
  OfflineEvaluatingSpeech,
  OfflineMeetingPack,
  QueuedMutation,
} from '@/lib/pwa/types'
import PendingSyncDrawer from './PendingSyncDrawer'
import './pwa.css'
import './offline-shell.css'

type OfflineTab = 'dashboard' | 'speeches' | 'resources' | 'admin'

function pickInitialTab(): OfflineTab {
  if (typeof window === 'undefined') return 'dashboard'
  const p = window.location.pathname
  if (p.startsWith('/admin/meetings')) return 'admin'
  if (p.startsWith('/member/speeches')) return 'speeches'
  if (p.startsWith('/member/resources')) return 'resources'
  return 'dashboard'
}

function fmtMeetingDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function OfflineAudienceNoteForm({
  speech,
  onQueue,
}: {
  speech: OfflineClubSpeech
  onQueue: (
    speech: OfflineClubSpeech,
    payload: AudienceNotePayload,
  ) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [suggestion, setSuggestion] = useState('')
  const [isAnonymous, setIsAnonymous] = useState(false)
  const [saved, setSaved] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    if (!note.trim()) {
      setErr('Please share what worked well before saving.')
      return
    }
    await onQueue(speech, {
      note: note.trim(),
      suggestion: suggestion.trim() || null,
      is_anonymous: isAnonymous,
    })
    setNote('')
    setSuggestion('')
    setIsAnonymous(false)
    setOpen(false)
    setSaved(true)
    window.setTimeout(() => setSaved(false), 4000)
  }

  return (
    <div style={{ marginTop: '0.75rem' }}>
      {saved && (
        <p className="offline-saved-toast" role="status">
          ✓ Saved to Pending Sync — will send automatically when signal returns.
        </p>
      )}
      {!open ? (
        <button
          type="button"
          className="offline-btn"
          onClick={() => setOpen(true)}
        >
          Leave encouragement note
        </button>
      ) : (
        <form className="offline-form" onSubmit={(e) => void handleSubmit(e)}>
          <label htmlFor={`off-note-${speech.id}`}>What worked well?</label>
          <textarea
            id={`off-note-${speech.id}`}
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Share a moment or strength that landed well…"
            required
          />
          <label htmlFor={`off-sug-${speech.id}`}>One suggestion (optional)</label>
          <textarea
            id={`off-sug-${speech.id}`}
            rows={2}
            maxLength={500}
            value={suggestion}
            onChange={(e) => setSuggestion(e.target.value)}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <input
              type="checkbox"
              checked={isAnonymous}
              onChange={(e) => setIsAnonymous(e.target.checked)}
            />
            Send anonymously
          </label>
          {err && <p className="pwa-queue-item__err">{err}</p>}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="submit" className="offline-btn offline-btn--primary">
              Save note to Pending Sync
            </button>
            <button
              type="button"
              className="offline-btn"
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

function OfflineEvaluationForm({
  speech,
  onQueue,
}: {
  speech: OfflineEvaluatingSpeech
  onQueue: (
    speech: OfflineEvaluatingSpeech,
    payload: EvaluationPayload,
  ) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [strengths, setStrengths] = useState(speech.evaluation?.strengths ?? '')
  const [improvements, setImprovements] = useState(speech.evaluation?.improvements ?? '')
  const [nextFocus, setNextFocus] = useState(speech.evaluation?.next_focus ?? '')
  const [notes, setNotes] = useState(speech.evaluation?.additional_notes ?? '')
  const [outcome, setOutcome] = useState(speech.evaluation?.outcome ?? '')
  const [saved, setSaved] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    if (!strengths.trim() && !improvements.trim() && !nextFocus.trim() && !notes.trim()) {
      setErr('Please enter feedback before saving.')
      return
    }
    await onQueue(speech, {
      evaluation_strengths: strengths.trim() || null,
      evaluation_improvements: improvements.trim() || null,
      evaluation_next_focus: nextFocus.trim() || null,
      feedback_notes: notes.trim() || null,
      evaluation_outcome: outcome || null,
      applied_audience_confirmed: speech.applied_audience_confirmed ?? null,
    })
    setOpen(false)
    setSaved(true)
    window.setTimeout(() => setSaved(false), 4000)
  }

  return (
    <div style={{ marginTop: '0.75rem' }}>
      {saved && (
        <p className="offline-saved-toast" role="status">
          ✓ Evaluation saved to Pending Sync — will send automatically when signal returns.
        </p>
      )}
      {!open ? (
        <button
          type="button"
          className="offline-btn offline-btn--primary"
          onClick={() => setOpen(true)}
        >
          {speech.evaluation ? 'Draft updated evaluation' : 'Write evaluation offline'}
        </button>
      ) : (
        <form className="offline-form" onSubmit={(e) => void handleSubmit(e)}>
          <label htmlFor={`off-str-${speech.id}`}>What worked well? (Continue)</label>
          <textarea
            id={`off-str-${speech.id}`}
            rows={3}
            maxLength={4000}
            value={strengths}
            onChange={(e) => setStrengths(e.target.value)}
          />
          <label htmlFor={`off-imp-${speech.id}`}>
            2–3 specific suggestions (Change)
          </label>
          <textarea
            id={`off-imp-${speech.id}`}
            rows={3}
            maxLength={4000}
            value={improvements}
            onChange={(e) => setImprovements(e.target.value)}
          />
          <label htmlFor={`off-next-${speech.id}`}>Focus for next speech</label>
          <input
            id={`off-next-${speech.id}`}
            type="text"
            maxLength={500}
            value={nextFocus}
            onChange={(e) => setNextFocus(e.target.value)}
          />
          <label htmlFor={`off-out-${speech.id}`}>Outcome (if Achievement/Diploma)</label>
          <select
            id={`off-out-${speech.id}`}
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
          >
            <option value="">Not yet assessed</option>
            <option value="passed">Passed — ready to move on</option>
            <option value="retry">Try again — repeat this assignment</option>
          </select>
          <label htmlFor={`off-notes-${speech.id}`}>Additional encouragement</label>
          <textarea
            id={`off-notes-${speech.id}`}
            rows={2}
            maxLength={4000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          {err && <p className="pwa-queue-item__err">{err}</p>}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="submit" className="offline-btn offline-btn--primary">
              Save evaluation to Pending Sync
            </button>
            <button
              type="button"
              className="offline-btn"
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

export default function OfflineShellClient() {
  const [tab, setTab] = useState<OfflineTab>('dashboard')
  const [pack, setPack] = useState<OfflineMeetingPack | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [isOnline, setIsOnline] = useState(false)
  const [pendingItems, setPendingItems] = useState<QueuedMutation[]>([])
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [pinnedUrls, setPinnedUrls] = useState<Set<string>>(new Set())
  const [selectedAdminMeetingId, setSelectedAdminMeetingId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const recordedOpenRef = useRef(false)

  const reloadLocalState = useCallback(async () => {
    const db = getOfflineDb()
    const cachedPack = await db.getActiveMeetingPack()
    setPack(cachedPack)
    if (cachedPack) {
      const items = await db.listQueuedMutations(cachedPack.userId)
      setPendingItems(items)
      if (cachedPack.adminMeetings?.length) {
        setSelectedAdminMeetingId((prev) => prev ?? cachedPack.adminMeetings![0].id)
      }
    }
    const pinned = await listPinnedPdfUrls()
    setPinnedUrls(new Set(pinned))
    setLoaded(true)
  }, [])

  useEffect(() => {
    let active = true
    if (!recordedOpenRef.current) {
      recordedOpenRef.current = true
      bufferOfflineUsageEvents([{ scope: 'portal', event_type: 'offline_shell_open' }])
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void flushOfflineUsageBuffer()
      }
    }
    queueMicrotask(() => {
      if (!active) return
      setTab(pickInitialTab())
      setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : false)
      void reloadLocalState()
    })

    const handleOnline = () => {
      setIsOnline(true)
      void flushOfflineUsageBuffer()
    }
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      active = false
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [reloadLocalState])

  // Derive active tab so a non-admin can never render the admin panel
  const effectiveTab: OfflineTab =
    loaded && tab === 'admin' && !pack?.isAdmin ? 'dashboard' : tab

  async function queueAudienceNote(
    speech: OfflineClubSpeech,
    payload: AudienceNotePayload,
  ) {
    if (!pack) return
    const now = new Date().toISOString()
    const item: QueuedMutation = {
      id: makeId(),
      userId: pack.userId,
      kind: 'audience_note',
      speechId: speech.id,
      speechTitle: speech.title,
      speakerName: speech.speaker_name,
      payload,
      status: 'pending',
      attempts: 0,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    }
    await getOfflineDb().enqueueMutation(item)
    bufferOfflineUsageEvents([{ scope: 'portal', event_type: 'offline_draft_queued' }])
    await reloadLocalState()
  }

  async function queueEvaluation(
    speech: OfflineEvaluatingSpeech,
    payload: EvaluationPayload,
  ) {
    if (!pack) return
    const now = new Date().toISOString()
    const item: QueuedMutation = {
      id: makeId(),
      userId: pack.userId,
      kind: 'evaluation',
      speechId: speech.id,
      speechTitle: speech.title,
      speakerName: speech.speaker_name,
      payload,
      status: 'pending',
      attempts: 0,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    }
    await getOfflineDb().enqueueMutation(item)
    bufferOfflineUsageEvents([{ scope: 'portal', event_type: 'offline_draft_queued' }])
    await reloadLocalState()
  }

  async function handleEditQueued(
    id: string,
    payload: AudienceNotePayload | EvaluationPayload,
  ) {
    if (!pack) return
    await getOfflineDb().updateQueuedMutation(id, pack.userId, (cur) => ({
      ...cur,
      payload,
      status: cur.status === 'failed' ? 'pending' : cur.status,
      lastError: null,
      updatedAt: new Date().toISOString(),
    }))
    await reloadLocalState()
  }

  async function handleDiscardQueued(id: string) {
    if (!pack) return
    await getOfflineDb().deleteQueuedMutation(id, pack.userId)
    await reloadLocalState()
  }

  async function handleSyncNow() {
    if (!pack || isSyncing) return
    setIsSyncing(true)
    try {
      const result = await flushOutbox({ userId: pack.userId, db: getOfflineDb() })
      if (result.syncedCount > 0) {
        bufferOfflineUsageEvents([
          {
            scope: 'portal',
            event_type: 'offline_draft_synced',
            delta: result.syncedCount,
          },
        ])
      }
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void flushOfflineUsageBuffer()
      }
      await reloadLocalState()
    } finally {
      setIsSyncing(false)
    }
  }

  async function handleCopyAgenda(meetingId: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(meetingId)
      window.setTimeout(() => setCopiedId(null), 2500)
    } catch {
      alert('Could not access clipboard automatically.')
    }
  }

  const hasAuthRequired = pendingItems.some((i) => i.status === 'auth_required')
  const selectedAdminMeeting =
    pack?.adminMeetings?.find((m) => m.id === selectedAdminMeetingId) ??
    pack?.adminMeetings?.[0] ??
    null

  return (
    <div className="offline-shell">
      <header className="offline-topbar">
        <div className="offline-topbar__brand">
          <span aria-hidden="true">🎙️</span>
          <span>Winchburgh</span>
        </div>
        <div className="offline-topbar__actions">
          <button
            type="button"
            className={`pwa-status-pill ${
              hasAuthRequired
                ? 'pwa-status-pill--auth'
                : pendingItems.length > 0
                  ? 'pwa-status-pill--pending'
                  : isOnline
                    ? 'pwa-status-pill--slow'
                    : 'pwa-status-pill--offline'
            }`}
            onClick={() => setDrawerOpen(true)}
          >
            <span className="pwa-status-pill__dot" aria-hidden="true" />
            {pendingItems.length > 0
              ? `Pending sync (${pendingItems.length})`
              : isOnline
                ? 'Slow connection'
                : 'Offline'}
          </button>
        </div>
      </header>

      <div className="offline-banner" role="status">
        <p className="offline-banner__text">
          {isOnline ? (
            <>
              <Wifi size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem' }} aria-hidden="true" />
              Slow connection — showing your saved Meeting Pack.
            </>
          ) : (
            <>
              <CloudOff size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem' }} aria-hidden="true" />
              Offline — showing your saved Meeting Pack.
            </>
          )}{' '}
          Last synced: {formatLastSynced(pack?.syncedAt ?? null)}
        </p>
        <button
          type="button"
          className="offline-retry-btn"
          onClick={() => window.location.reload()}
        >
          <RefreshCw size={14} aria-hidden="true" />
          Retry live page
        </button>
      </div>

      <main className="offline-main">
        {!loaded ? (
          <p className="offline-sub">Loading your saved Meeting Pack…</p>
        ) : !pack ? (
          <div className="offline-empty">
            <h1 className="offline-heading">No saved Meeting Pack yet</h1>
            <p className="offline-sub">
              Open the member portal once while connected to Wi-Fi or mobile data and we&apos;ll
              automatically save upcoming agendas, speeches, and role guides for offline meetings.
            </p>
            <button
              type="button"
              className="offline-btn offline-btn--primary"
              onClick={() => window.location.reload()}
            >
              <RefreshCw size={15} aria-hidden="true" /> Retry connection
            </button>
          </div>
        ) : effectiveTab === 'dashboard' ? (
          <section aria-label="Upcoming meetings">
            <h1 className="offline-heading">Upcoming Meetings</h1>
            <p className="offline-sub">
              Volunteering, dropping roles, and profile changes require a connection. You can
              draft audience notes and evaluations in the Speeches tab right now.
            </p>

            {pack.upcomingMeetings.length === 0 ? (
              <div className="offline-empty">No upcoming meetings cached.</div>
            ) : (
              pack.upcomingMeetings.map((meeting) => (
                <article key={meeting.id} className="offline-card">
                  <h2 className="offline-card__title">
                    {fmtMeetingDate(meeting.meeting_date)}
                  </h2>
                  <p className="offline-card__meta">
                    Theme: {meeting.theme || 'TBD'}
                    {meeting.agenda_notes ? ` · ${meeting.agenda_notes}` : ''}
                  </p>
                  {meeting.assignments.map((a) => (
                    <div key={a.id} className="offline-role-row">
                      <span className="offline-role-row__name">
                        {a.role_name}
                        {a.speech_title ? ` — "${a.speech_title}"` : ''}
                      </span>
                      {a.member_id ? (
                        <span className="offline-role-row__who">
                          {a.assignee_name || 'Member'}
                        </span>
                      ) : (
                        <span className="offline-role-row__open">Open (online to volunteer)</span>
                      )}
                    </div>
                  ))}
                </article>
              ))
            )}
          </section>
        ) : effectiveTab === 'speeches' ? (
          <section aria-label="Speeches and offline feedback">
            <h1 className="offline-heading">Speeches &amp; Feedback</h1>
            <p className="offline-sub">
              Notes and evaluations saved here are stored safely on this phone and sent
              automatically once signal returns.
            </p>

            {pack.evaluatingSpeeches.length > 0 && (
              <>
                <h2 className="offline-section-title">Speeches You&apos;re Evaluating</h2>
                {pack.evaluatingSpeeches.map((speech) => (
                  <article key={speech.id} className="offline-card">
                    <h3 className="offline-card__title">{speech.title}</h3>
                    <p className="offline-card__meta">
                      Speaker: {speech.speaker_name}
                      {speech.target_length ? ` · ${speech.target_length}` : ''}
                      {speech.speech_date ? ` · ${fmtMeetingDate(speech.speech_date)}` : ''}
                    </p>
                    {speech.chair_intro && (
                      <p className="offline-card__meta">Intro / Aim: {speech.chair_intro}</p>
                    )}
                    {speech.shared_material?.script_text && (
                      <details style={{ marginTop: '0.5rem' }}>
                        <summary style={{ cursor: 'pointer', color: '#7dd3fc', fontSize: '0.88rem' }}>
                          Read shared script
                        </summary>
                        <pre className="offline-script">{speech.shared_material.script_text}</pre>
                      </details>
                    )}
                    {speech.attachments.length > 0 && (
                      <div style={{ marginTop: '0.6rem' }}>
                        <span className="offline-pill offline-pill--online-only">
                          {speech.attachments.length} attachment
                          {speech.attachments.length === 1 ? '' : 's'} — Available online
                        </span>
                      </div>
                    )}
                    <OfflineEvaluationForm speech={speech} onQueue={queueEvaluation} />
                  </article>
                ))}
              </>
            )}

            <h2 className="offline-section-title">Club Speeches (Audience Notes)</h2>
            {pack.clubSpeeches.length === 0 ? (
              <div className="offline-card">No recent club speeches in your cached pack.</div>
            ) : (
              pack.clubSpeeches.map((speech) => {
                const queuedForSpeech = pendingItems.filter(
                  (i) => i.kind === 'audience_note' && i.speechId === speech.id,
                )
                return (
                  <article key={speech.id} className="offline-card">
                    <h3 className="offline-card__title">{speech.title}</h3>
                    <p className="offline-card__meta">
                      Speaker: {speech.speaker_name}
                      {speech.speech_date ? ` · ${fmtMeetingDate(speech.speech_date)}` : ''}
                    </p>
                    {speech.chair_intro && (
                      <p className="offline-card__meta">{speech.chair_intro}</p>
                    )}
                    {speech.shared_material?.script_text && (
                      <details style={{ marginTop: '0.5rem' }}>
                        <summary style={{ cursor: 'pointer', color: '#7dd3fc', fontSize: '0.88rem' }}>
                          Read shared script
                        </summary>
                        <pre className="offline-script">{speech.shared_material.script_text}</pre>
                      </details>
                    )}
                    {speech.attachments.length > 0 && (
                      <div style={{ marginTop: '0.6rem' }}>
                        <span className="offline-pill offline-pill--online-only">
                          {speech.attachments.length} attachment
                          {speech.attachments.length === 1 ? '' : 's'} — Available online
                        </span>
                      </div>
                    )}
                    {queuedForSpeech.length > 0 && (
                      <p className="offline-saved-toast" style={{ color: '#7dd3fc' }}>
                        {queuedForSpeech.length} note{queuedForSpeech.length === 1 ? '' : 's'} in
                        Pending Sync
                      </p>
                    )}
                    <OfflineAudienceNoteForm speech={speech} onQueue={queueAudienceNote} />
                  </article>
                )
              })
            )}

            <h2 className="offline-section-title">Your Speeches</h2>
            {pack.mySpeeches.length === 0 ? (
              <div className="offline-card">No personal speeches cached yet.</div>
            ) : (
              pack.mySpeeches.map((speech) => (
                <article key={speech.id} className="offline-card">
                  <h3 className="offline-card__title">{speech.title}</h3>
                  <p className="offline-card__meta">
                    {speech.speech_date ? fmtMeetingDate(speech.speech_date) : 'Date TBD'}
                    {speech.pathway ? ` · ${speech.pathway}` : ''}
                    {speech.evaluator_name ? ` · Evaluator: ${speech.evaluator_name}` : ''}
                  </p>
                  {speech.evaluation?.strengths && (
                    <p style={{ fontSize: '0.88rem', color: '#e2e8f0', margin: '0.4rem 0' }}>
                      <strong>Continue:</strong> {speech.evaluation.strengths}
                    </p>
                  )}
                  {speech.evaluation?.improvements && (
                    <p style={{ fontSize: '0.88rem', color: '#e2e8f0', margin: '0.4rem 0' }}>
                      <strong>Change:</strong> {speech.evaluation.improvements}
                    </p>
                  )}
                </article>
              ))
            )}
          </section>
        ) : effectiveTab === 'resources' ? (
          <section aria-label="Role resources">
            <h1 className="offline-heading">Role Resources</h1>
            <p className="offline-sub">
              Text role guides are cached automatically. Video guides and unpinned files are
              available online.
            </p>
            <div className="offline-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <strong>Member Portal Video Walkthroughs</strong>
                <span className="offline-pill offline-pill--online-only">Available online</span>
              </div>
            </div>

            {pack.roles.map((role) => (
              <article key={role.id} className="offline-card">
                <h2 className="offline-card__title">{role.name}</h2>
                {role.description && <p className="offline-card__meta">{role.description}</p>}
                {role.resources.map((res) => (
                  <div key={res.id} style={{ marginTop: '0.75rem' }}>
                    <h3 style={{ margin: '0 0 0.35rem', fontSize: '0.96rem', color: '#7dd3fc' }}>
                      {res.title}
                    </h3>
                    <pre className="offline-script">{res.body}</pre>
                    {res.files.length > 0 && (
                      <ul className="offline-file-list">
                        {res.files.map((f) => {
                          const isSaved = pinnedUrls.has(f.public_url)
                          return (
                            <li key={f.id} className="offline-file-item">
                              <span>📎 {f.file_name}</span>
                              {isSaved ? (
                                <a
                                  href={f.public_url}
                                  className="offline-pill offline-pill--saved"
                                  style={{ textDecoration: 'none' }}
                                >
                                  Saved offline — Open
                                </a>
                              ) : (
                                <span className="offline-pill offline-pill--online-only">
                                  Available online
                                </span>
                              )}
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </div>
                ))}
              </article>
            ))}
          </section>
        ) : (
          <section aria-label="Admin meeting-night roster">
            <h1 className="offline-heading">Admin · Meeting Roster</h1>
            <p className="offline-sub">
              Read-only offline view for running the night. Roster changes and role-picker actions
              require a connection.
            </p>

            {!pack.adminMeetings || pack.adminMeetings.length === 0 ? (
              <div className="offline-empty">No upcoming admin meetings cached.</div>
            ) : (
              <>
                <div className="offline-meeting-picker">
                  {pack.adminMeetings.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`offline-meeting-chip${
                        selectedAdminMeeting?.id === m.id ? ' is-active' : ''
                      }`}
                      onClick={() => setSelectedAdminMeetingId(m.id)}
                    >
                      {fmtMeetingDate(m.meeting_date)}
                    </button>
                  ))}
                </div>

                {selectedAdminMeeting && (
                  <article className="offline-card">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.6rem',
                        marginBottom: '0.75rem',
                      }}
                    >
                      <div>
                        <h2 className="offline-card__title">
                          {fmtMeetingDate(selectedAdminMeeting.meeting_date)}
                        </h2>
                        <p className="offline-card__meta" style={{ marginBottom: 0 }}>
                          Theme: {selectedAdminMeeting.theme || 'TBD'} · Attendance:{' '}
                          {selectedAdminMeeting.present_count}/{selectedAdminMeeting.total_members}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="offline-btn offline-btn--primary"
                        onClick={() =>
                          void handleCopyAgenda(
                            selectedAdminMeeting.id,
                            selectedAdminMeeting.formattedAgendaText ||
                              formatMeetingAgendaText({
                                meeting_date: selectedAdminMeeting.meeting_date,
                                theme: selectedAdminMeeting.theme,
                                agenda_notes: selectedAdminMeeting.agenda_notes,
                                meeting_assignments: selectedAdminMeeting.assignments.map(
                                  (a, idx) => ({
                                    ...a,
                                    sort_order: idx,
                                    profiles: a.assignee_name
                                      ? { full_name: a.assignee_name }
                                      : null,
                                  }),
                                ),
                              }),
                          )
                        }
                      >
                        <Copy size={14} aria-hidden="true" />
                        {copiedId === selectedAdminMeeting.id ? 'Copied!' : 'Copy Programme'}
                      </button>
                    </div>

                    {selectedAdminMeeting.assignments.map((a) => (
                      <div key={a.id} className="offline-role-row">
                        <span className="offline-role-row__name">
                          {a.role_name}
                          {a.speech_title ? ` — "${a.speech_title}"` : ''}
                        </span>
                        {a.member_id ? (
                          <span className="offline-role-row__who">
                            {a.assignee_name || 'Member'}
                          </span>
                        ) : (
                          <span className="offline-role-row__open">Open</span>
                        )}
                      </div>
                    ))}

                    {selectedAdminMeeting.summary_notes && (
                      <div style={{ marginTop: '0.85rem' }}>
                        <h3 style={{ margin: '0 0 0.35rem', fontSize: '0.9rem', color: '#7dd3fc' }}>
                          Summary Notes
                        </h3>
                        <pre className="offline-script">
                          {selectedAdminMeeting.summary_notes}
                        </pre>
                      </div>
                    )}
                  </article>
                )}
              </>
            )}
          </section>
        )}
      </main>

      <nav className="offline-bottom-nav" aria-label="Offline portal navigation">
        <button
          type="button"
          className={`offline-bottom-nav__item${effectiveTab === 'dashboard' ? ' is-active' : ''}`}
          aria-current={effectiveTab === 'dashboard' ? 'page' : undefined}
          onClick={() => setTab('dashboard')}
        >
          <Calendar size={18} aria-hidden="true" />
          <span>Dashboard</span>
        </button>
        <button
          type="button"
          className={`offline-bottom-nav__item${effectiveTab === 'speeches' ? ' is-active' : ''}`}
          aria-current={effectiveTab === 'speeches' ? 'page' : undefined}
          onClick={() => setTab('speeches')}
        >
          <Mic size={18} aria-hidden="true" />
          <span>Speeches</span>
        </button>
        <button
          type="button"
          className={`offline-bottom-nav__item${effectiveTab === 'resources' ? ' is-active' : ''}`}
          aria-current={effectiveTab === 'resources' ? 'page' : undefined}
          onClick={() => setTab('resources')}
        >
          <BookOpen size={18} aria-hidden="true" />
          <span>Resources</span>
        </button>
        {pack?.isAdmin && (
          <button
            type="button"
            className={`offline-bottom-nav__item${effectiveTab === 'admin' ? ' is-active' : ''}`}
            aria-current={effectiveTab === 'admin' ? 'page' : undefined}
            onClick={() => setTab('admin')}
          >
            <Shield size={18} aria-hidden="true" />
            <span>Admin</span>
          </button>
        )}
      </nav>

      <PendingSyncDrawer
        open={drawerOpen}
        items={pendingItems}
        isSyncing={isSyncing}
        isOnline={isOnline}
        lastSyncedAt={pack?.syncedAt ?? null}
        onClose={() => setDrawerOpen(false)}
        onSyncNow={() => void handleSyncNow()}
        onEditItem={handleEditQueued}
        onDiscardItem={handleDiscardQueued}
      />
    </div>
  )
}
