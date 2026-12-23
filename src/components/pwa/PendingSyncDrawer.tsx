'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { RefreshCw, Trash2, Pencil, X } from 'lucide-react'
import { formatLastSynced } from '@/lib/pwa/sync-engine'
import type {
  AudienceNotePayload,
  EvaluationPayload,
  QueuedMutation,
} from '@/lib/pwa/types'
import './pwa.css'

export interface PendingSyncDrawerProps {
  open: boolean
  items: QueuedMutation[]
  isSyncing: boolean
  isOnline: boolean
  lastSyncedAt: string | null
  onClose: () => void
  onSyncNow: () => void
  onEditItem: (
    id: string,
    payload: AudienceNotePayload | EvaluationPayload,
  ) => Promise<void> | void
  onDiscardItem: (id: string) => Promise<void> | void
}

function statusLabel(status: QueuedMutation['status']): string {
  switch (status) {
    case 'syncing':
      return 'Syncing…'
    case 'auth_required':
      return 'Sign in required'
    case 'failed':
      return 'Needs attention'
    default:
      return 'Pending'
  }
}

export default function PendingSyncDrawer({
  open,
  items,
  isSyncing,
  isOnline,
  lastSyncedAt,
  onClose,
  onSyncNow,
  onEditItem,
  onDiscardItem,
}: PendingSyncDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftNote, setDraftNote] = useState('')
  const [draftSuggestion, setDraftSuggestion] = useState('')
  const [draftAnonymous, setDraftAnonymous] = useState(false)
  const [draftStrengths, setDraftStrengths] = useState('')
  const [draftImprovements, setDraftImprovements] = useState('')
  const [draftNextFocus, setDraftNextFocus] = useState('')
  const [draftFeedbackNotes, setDraftFeedbackNotes] = useState('')
  const [draftOutcome, setDraftOutcome] = useState('')
  const [draftApplied, setDraftApplied] = useState('')

  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    function handleClose() {
      setEditingId(null)
      onCloseRef.current()
    }

    dialog.addEventListener('close', handleClose)

    let cleanupBackdrop: (() => void) | undefined
    if (
      typeof HTMLDialogElement !== 'undefined' &&
      !('closedBy' in HTMLDialogElement.prototype)
    ) {
      let pressedOutside = false
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect()
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
      }
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e)
      }
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close()
        }
        pressedOutside = false
      }
      dialog.addEventListener('pointerdown', onPointerDown)
      dialog.addEventListener('pointerup', onPointerUp)
      cleanupBackdrop = () => {
        dialog.removeEventListener('pointerdown', onPointerDown)
        dialog.removeEventListener('pointerup', onPointerUp)
      }
    }

    return () => {
      dialog.removeEventListener('close', handleClose)
      cleanupBackdrop?.()
    }
  }, [])

  function startEditing(item: QueuedMutation) {
    setEditingId(item.id)
    if (item.kind === 'audience_note') {
      const p = item.payload as AudienceNotePayload
      setDraftNote(p.note ?? '')
      setDraftSuggestion(p.suggestion ?? '')
      setDraftAnonymous(Boolean(p.is_anonymous))
    } else {
      const p = item.payload as EvaluationPayload
      setDraftStrengths(p.evaluation_strengths ?? '')
      setDraftImprovements(p.evaluation_improvements ?? '')
      setDraftNextFocus(p.evaluation_next_focus ?? '')
      setDraftFeedbackNotes(p.feedback_notes ?? '')
      setDraftOutcome(p.evaluation_outcome ?? '')
      setDraftApplied(p.applied_audience_confirmed ?? '')
    }
  }

  async function saveEdit(item: QueuedMutation) {
    if (item.kind === 'audience_note') {
      if (!draftNote.trim()) return
      await onEditItem(item.id, {
        note: draftNote.trim(),
        suggestion: draftSuggestion.trim() || null,
        is_anonymous: draftAnonymous,
      })
    } else {
      await onEditItem(item.id, {
        evaluation_strengths: draftStrengths.trim() || null,
        evaluation_improvements: draftImprovements.trim() || null,
        evaluation_next_focus: draftNextFocus.trim() || null,
        feedback_notes: draftFeedbackNotes.trim() || null,
        evaluation_outcome: draftOutcome.trim() || null,
        applied_audience_confirmed: draftApplied.trim() || null,
      })
    }
    setEditingId(null)
  }

  const hasAuthRequired = items.some((i) => i.status === 'auth_required')

  return (
    <dialog
      ref={dialogRef}
      className="pwa-drawer"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="pwa-drawer__inner">
        <header className="pwa-drawer__header">
          <h2 id={titleId} className="pwa-drawer__title">
            Pending Sync ({items.length})
          </h2>
          <button
            type="button"
            className="pwa-drawer__close"
            onClick={onClose}
            aria-label="Close pending sync drawer"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="pwa-drawer__body">
          {hasAuthRequired && (
            <div className="pwa-drawer__auth-banner" role="alert">
              <span>
                Your session expired while offline. Your saved drafts are safe on this
                device and will send automatically once you sign back in.
              </span>
              <a href="/login" className="pwa-drawer__auth-link">
                Sign back in →
              </a>
            </div>
          )}

          {items.length === 0 ? (
            <div className="pwa-drawer__empty">
              Everything is synced. Audience notes and evaluations written offline will
              appear here until sent.
            </div>
          ) : (
            items.map((item) => {
              const isEditing = editingId === item.id
              const audiencePayload =
                item.kind === 'audience_note' ? (item.payload as AudienceNotePayload) : null
              const evalPayload =
                item.kind === 'evaluation' ? (item.payload as EvaluationPayload) : null

              return (
                <article key={item.id} className="pwa-queue-item">
                  <div className="pwa-queue-item__top">
                    <div>
                      <h3 className="pwa-queue-item__heading">
                        {item.kind === 'audience_note'
                          ? 'Audience encouragement note'
                          : 'Speech evaluation'}
                      </h3>
                      <p className="pwa-queue-item__sub">
                        {item.speechTitle}
                        {item.speakerName ? ` · ${item.speakerName}` : ''}
                      </p>
                    </div>
                    <span
                      className={`pwa-queue-item__badge pwa-queue-item__badge--${item.status}`}
                    >
                      {statusLabel(item.status)}
                    </span>
                  </div>

                  {!isEditing && audiencePayload && (
                    <>
                      <p className="pwa-queue-item__text">
                        <strong>What worked well:</strong> {audiencePayload.note}
                      </p>
                      {audiencePayload.suggestion && (
                        <p className="pwa-queue-item__text">
                          <strong>Suggestion:</strong> {audiencePayload.suggestion}
                        </p>
                      )}
                      {audiencePayload.is_anonymous && (
                        <p className="pwa-queue-item__sub">Sending anonymously</p>
                      )}
                    </>
                  )}

                  {!isEditing && evalPayload && (
                    <>
                      {evalPayload.evaluation_strengths && (
                        <p className="pwa-queue-item__text">
                          <strong>Continue:</strong> {evalPayload.evaluation_strengths}
                        </p>
                      )}
                      {evalPayload.evaluation_improvements && (
                        <p className="pwa-queue-item__text">
                          <strong>Change:</strong> {evalPayload.evaluation_improvements}
                        </p>
                      )}
                      {evalPayload.evaluation_next_focus && (
                        <p className="pwa-queue-item__text">
                          <strong>Next focus:</strong> {evalPayload.evaluation_next_focus}
                        </p>
                      )}
                      {evalPayload.feedback_notes && (
                        <p className="pwa-queue-item__text">
                          <strong>Notes:</strong> {evalPayload.feedback_notes}
                        </p>
                      )}
                    </>
                  )}

                  {isEditing && item.kind === 'audience_note' && (
                    <div className="pwa-queue-edit">
                      <label htmlFor={`edit-note-${item.id}`}>What worked well?</label>
                      <textarea
                        id={`edit-note-${item.id}`}
                        rows={3}
                        maxLength={500}
                        value={draftNote}
                        onChange={(e) => setDraftNote(e.target.value)}
                      />
                      <label htmlFor={`edit-sug-${item.id}`}>Suggestion (optional)</label>
                      <textarea
                        id={`edit-sug-${item.id}`}
                        rows={2}
                        maxLength={500}
                        value={draftSuggestion}
                        onChange={(e) => setDraftSuggestion(e.target.value)}
                      />
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <input
                          type="checkbox"
                          checked={draftAnonymous}
                          onChange={(e) => setDraftAnonymous(e.target.checked)}
                        />
                        Send anonymously
                      </label>
                      <div className="pwa-queue-item__actions">
                        <button
                          type="button"
                          className="pwa-drawer-btn pwa-drawer-btn--primary"
                          onClick={() => void saveEdit(item)}
                        >
                          Save changes
                        </button>
                        <button
                          type="button"
                          className="pwa-drawer-btn"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {isEditing && item.kind === 'evaluation' && (
                    <div className="pwa-queue-edit">
                      <label htmlFor={`edit-str-${item.id}`}>What worked well? (Continue)</label>
                      <textarea
                        id={`edit-str-${item.id}`}
                        rows={3}
                        maxLength={4000}
                        value={draftStrengths}
                        onChange={(e) => setDraftStrengths(e.target.value)}
                      />
                      <label htmlFor={`edit-imp-${item.id}`}>Suggestions (Change)</label>
                      <textarea
                        id={`edit-imp-${item.id}`}
                        rows={3}
                        maxLength={4000}
                        value={draftImprovements}
                        onChange={(e) => setDraftImprovements(e.target.value)}
                      />
                      <label htmlFor={`edit-next-${item.id}`}>Focus for next speech</label>
                      <input
                        id={`edit-next-${item.id}`}
                        type="text"
                        maxLength={500}
                        value={draftNextFocus}
                        onChange={(e) => setDraftNextFocus(e.target.value)}
                      />
                      <label htmlFor={`edit-notes-${item.id}`}>Additional notes</label>
                      <textarea
                        id={`edit-notes-${item.id}`}
                        rows={2}
                        maxLength={4000}
                        value={draftFeedbackNotes}
                        onChange={(e) => setDraftFeedbackNotes(e.target.value)}
                      />
                      <div className="pwa-queue-item__actions">
                        <button
                          type="button"
                          className="pwa-drawer-btn pwa-drawer-btn--primary"
                          onClick={() => void saveEdit(item)}
                        >
                          Save changes
                        </button>
                        <button
                          type="button"
                          className="pwa-drawer-btn"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {item.lastError && <p className="pwa-queue-item__err">{item.lastError}</p>}

                  {!isEditing && (
                    <div className="pwa-queue-item__actions">
                      <button
                        type="button"
                        className="pwa-drawer-btn"
                        onClick={() => startEditing(item)}
                      >
                        <Pencil size={14} aria-hidden="true" /> Edit
                      </button>
                      <button
                        type="button"
                        className="pwa-drawer-btn pwa-drawer-btn--danger"
                        onClick={() => void onDiscardItem(item.id)}
                      >
                        <Trash2 size={14} aria-hidden="true" /> Discard
                      </button>
                    </div>
                  )}
                </article>
              )
            })
          )}
        </div>

        <footer className="pwa-drawer__footer">
          <span className="pwa-drawer__meta">
            {isOnline ? 'Online' : 'Offline'} · Last synced: {formatLastSynced(lastSyncedAt)}
          </span>
          <button
            type="button"
            className="pwa-drawer-btn pwa-drawer-btn--primary"
            disabled={isSyncing || items.length === 0}
            onClick={onSyncNow}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {isSyncing ? 'Syncing…' : 'Sync now'}
          </button>
        </footer>
      </div>
    </dialog>
  )
}
