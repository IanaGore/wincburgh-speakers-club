'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  GENERAL_PATHWAY_CODE,
  GENERAL_PATHWAY_LABEL,
  PATHWAY_DEFINITIONS,
  getPathwayLabel,
  normalizePathwayCode,
} from '@/lib/pathways'
import { savePrivateNotes, updateSpeech } from './actions'
import DeleteSpeechButton from './DeleteSpeechButton'
import RemoveSessionSpeechButton from './RemoveSessionSpeechButton'
import { fmtDate, type MeetingOption, type MemberOption, type SpeechItem } from './types'

type SpeechCardProps = {
  speech: SpeechItem
  meetings: MeetingOption[]
  evaluatorOptions: MemberOption[]
  todayIso: string
}

function getStatusBadge(speech: SpeechItem, todayIso: string): { label: string; className: string } {
  if (speech.status === 'passed' || speech.evaluation_outcome === 'passed') {
    return { label: 'Passed', className: 'wsc-tag wsc-tag-sage' }
  }
  if (speech.status === 'retry' || speech.evaluation_outcome === 'retry') {
    return { label: 'Try again', className: 'wsc-tag wsc-tag-gold' }
  }
  if (speech.status === 'planned' || (speech.speech_date && speech.speech_date > todayIso)) {
    return { label: 'Planned', className: 'wsc-tag wsc-tag-clay' }
  }
  return { label: 'Delivered', className: 'wsc-tag' }
}

export default function SpeechCard({
  speech,
  meetings,
  evaluatorOptions,
  todayIso,
}: SpeechCardProps) {
  const router = useRouter()
  const [isEditing, setIsEditing] = useState(false)
  const [showNotes, setShowNotes] = useState(false)
  const [isPending, startTransition] = useTransition()
  const [editError, setEditError] = useState<string | null>(null)
  const [notesError, setNotesError] = useState<string | null>(null)
  const [notesSaved, setNotesSaved] = useState(false)

  // Edit form controlled state
  const [title, setTitle] = useState(speech.title === 'Untitled Speech' ? '' : speech.title)
  const [speechDate, setSpeechDate] = useState(speech.speech_date ?? '')
  const [pathway, setPathway] = useState(speech.pathway ?? '')
  const [project, setProject] = useState(speech.project ?? '')
  const [targetLength, setTargetLength] = useState(speech.target_length ?? '6 - 8 minutes')
  const [actualLength, setActualLength] = useState(speech.actual_length ?? '')
  const [chairIntro, setChairIntro] = useState(speech.chair_intro ?? '')
  const [meetingId, setMeetingId] = useState(speech.meeting_id ?? '')
  const [evaluatorId, setEvaluatorId] = useState(speech.evaluator_id ?? '')
  const [status, setStatus] = useState(speech.status)

  // Private notes state
  const [focusGoal, setFocusGoal] = useState(speech.private_note?.focus_goal ?? '')
  const [prepNotes, setPrepNotes] = useState(speech.private_note?.prep_notes ?? '')
  const [reflectionNotes, setReflectionNotes] = useState(speech.private_note?.reflection_notes ?? '')

  const hasEvaluation = Boolean(speech.evaluated_at || speech.feedback_notes?.trim())
  const isSessionLinked = Boolean(speech.meeting_assignment_id)
  const canDropSlot =
    isSessionLinked && (!speech.speech_date || speech.speech_date >= todayIso)
  const isUntitled = !speech.title.trim() || speech.title.trim() === 'Untitled Speech'
  const statusBadge = getStatusBadge(speech, todayIso)

  const normalizedPathway = normalizePathwayCode(speech.pathway)
  const isCustomLegacyPathway = Boolean(
    pathway &&
      pathway.toUpperCase() !== GENERAL_PATHWAY_CODE &&
      !normalizePathwayCode(pathway),
  )

  const hasSavedPrivateNotes = Boolean(
    speech.private_note?.focus_goal?.trim() ||
      speech.private_note?.prep_notes?.trim() ||
      speech.private_note?.reflection_notes?.trim(),
  )

  function openEdit() {
    setTitle(speech.title === 'Untitled Speech' ? '' : speech.title)
    setSpeechDate(speech.speech_date ?? '')
    setPathway(speech.pathway ?? '')
    setProject(speech.project ?? '')
    setTargetLength(speech.target_length ?? '')
    setActualLength(speech.actual_length ?? '')
    setChairIntro(speech.chair_intro ?? '')
    setMeetingId(speech.meeting_id ?? '')
    setEvaluatorId(speech.evaluator_id ?? '')
    setStatus(speech.status)
    setEditError(null)
    setIsEditing(true)
  }

  function handleSaveEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setEditError(null)

    const fd = new FormData()
    fd.set('speech_id', speech.id)
    fd.set('title', title)
    fd.set('speech_date', speechDate)
    fd.set('pathway', pathway)
    fd.set('project', project)
    fd.set('target_length', targetLength)
    fd.set('actual_length', actualLength)
    fd.set('chair_intro', chairIntro)
    fd.set('meeting_id', meetingId)
    fd.set('evaluator_id', evaluatorId)
    fd.set('status', status)

    startTransition(async () => {
      try {
        const res = await updateSpeech(fd)
        if (res?.error) {
          setEditError(res.error)
          return
        }
        setIsEditing(false)
        router.refresh()
      } catch {
        setEditError('Could not save changes. Please try again.')
      }
    })
  }

  function handleSaveNotes(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setNotesError(null)
    setNotesSaved(false)

    const fd = new FormData()
    fd.set('speech_id', speech.id)
    fd.set('focus_goal', focusGoal)
    fd.set('prep_notes', prepNotes)
    fd.set('reflection_notes', reflectionNotes)

    startTransition(async () => {
      try {
        const res = await savePrivateNotes(fd)
        if (res?.error) {
          setNotesError(res.error)
          return
        }
        setNotesSaved(true)
        router.refresh()
        setTimeout(() => setNotesSaved(false), 3000)
      } catch {
        setNotesError('Could not save private notes.')
      }
    })
  }

  return (
    <article className="wsc-card speech-entry">
      {isEditing ? (
        <form onSubmit={handleSaveEdit} className="speech-edit-form">
          <div className="speech-edit-form__header">
            <h3 className="speech-card__title">Edit Speech Details</h3>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="wsc-btn wsc-btn-sm wsc-btn-ghost"
            >
              Cancel
            </button>
          </div>

          <div className="speech-edit-form__grid">
            <div className="speech-edit-form__field speech-edit-form__field--full">
              <label htmlFor={`edit-title-${speech.id}`} className="wsc-label">
                Speech Title *
              </label>
              <input
                id={`edit-title-${speech.id}`}
                type="text"
                required
                maxLength={200}
                placeholder="Enter speech title"
                className="wsc-input"
                value={title}
                onChange={e => setTitle(e.target.value)}
              />
            </div>

            <div className="speech-edit-form__field">
              <label htmlFor={`edit-date-${speech.id}`} className="wsc-label">
                Speech Date
              </label>
              <input
                id={`edit-date-${speech.id}`}
                type="date"
                className="wsc-input"
                value={speechDate}
                onChange={e => setSpeechDate(e.target.value)}
              />
            </div>

            <div className="speech-edit-form__field">
              <label htmlFor={`edit-pathway-${speech.id}`} className="wsc-label">
                ASC Level / Category
              </label>
              <select
                id={`edit-pathway-${speech.id}`}
                className="wsc-input"
                value={pathway}
                onChange={e => setPathway(e.target.value)}
              >
                <option value="">Select ASC level…</option>
                <optgroup label="Foundation">
                  {PATHWAY_DEFINITIONS.foundation.map(item => (
                    <option key={item.code} value={item.code}>
                      {item.code} — {item.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Advanced (Certificate of Achievement)">
                  {PATHWAY_DEFINITIONS.advanced.map(item => (
                    <option key={item.code} value={item.code}>
                      {item.code} — {item.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Other">
                  <option value={GENERAL_PATHWAY_CODE}>{GENERAL_PATHWAY_LABEL}</option>
                  {isCustomLegacyPathway && <option value={pathway}>{pathway}</option>}
                </optgroup>
              </select>
            </div>

            <div className="speech-edit-form__field">
              <label htmlFor={`edit-target-${speech.id}`} className="wsc-label">
                Estimated / Target Length
              </label>
              <input
                id={`edit-target-${speech.id}`}
                type="text"
                maxLength={50}
                placeholder="e.g. 6 - 8 minutes"
                className="wsc-input"
                value={targetLength}
                onChange={e => setTargetLength(e.target.value)}
              />
            </div>

            <div className="speech-edit-form__field">
              <label htmlFor={`edit-actual-${speech.id}`} className="wsc-label">
                Actual Delivered Time
              </label>
              <input
                id={`edit-actual-${speech.id}`}
                type="text"
                maxLength={50}
                placeholder="e.g. 6m 42s"
                className="wsc-input"
                value={actualLength}
                onChange={e => setActualLength(e.target.value)}
              />
            </div>

            <div className="speech-edit-form__field">
              <label htmlFor={`edit-evaluator-${speech.id}`} className="wsc-label">
                Evaluator
              </label>
              <select
                id={`edit-evaluator-${speech.id}`}
                className="wsc-input"
                value={evaluatorId}
                disabled={hasEvaluation}
                onChange={e => setEvaluatorId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {evaluatorOptions.map(member => (
                  <option key={member.id} value={member.id}>
                    {member.full_name}
                  </option>
                ))}
              </select>
              {hasEvaluation && (
                <span className="speech-edit-form__note">
                  Evaluator cannot be changed once feedback has been saved.
                </span>
              )}
            </div>

            <div className="speech-edit-form__field">
              <label htmlFor={`edit-status-${speech.id}`} className="wsc-label">
                Status
              </label>
              <select
                id={`edit-status-${speech.id}`}
                className="wsc-input"
                value={status}
                disabled={
                  speech.evaluation_outcome === 'passed' ||
                  speech.evaluation_outcome === 'retry'
                }
                onChange={e => setStatus(e.target.value)}
              >
                <option value="planned">Planned</option>
                <option value="delivered">Delivered</option>
                {(speech.evaluation_outcome === 'passed' || speech.status === 'passed') && (
                  <option value="passed">Passed</option>
                )}
                {speech.evaluation_outcome === 'retry' && (
                  <option value="retry">Try again</option>
                )}
              </select>
            </div>

            {!isSessionLinked && (
              <div className="speech-edit-form__field speech-edit-form__field--full">
                <label htmlFor={`edit-meeting-${speech.id}`} className="wsc-label">
                  Linked Club Session (Optional)
                </label>
                <select
                  id={`edit-meeting-${speech.id}`}
                  className="wsc-input"
                  value={meetingId}
                  onChange={e => setMeetingId(e.target.value)}
                >
                  <option value="">None / External speech</option>
                  {meetings.map(m => (
                    <option key={m.id} value={m.id}>
                      {fmtDate(m.meeting_date)}
                      {m.theme ? ` — ${m.theme}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="speech-edit-form__field speech-edit-form__field--full">
              <label htmlFor={`edit-chair-${speech.id}`} className="wsc-label">
                Speech Aim / Intro Note for Chair
              </label>
              <textarea
                id={`edit-chair-${speech.id}`}
                rows={2}
                maxLength={500}
                placeholder="Brief aim or introduction note the Chair can read when introducing you…"
                className="wsc-textarea speech-edit-form__textarea"
                value={chairIntro}
                onChange={e => setChairIntro(e.target.value)}
              />
            </div>

            <div className="speech-edit-form__field speech-edit-form__field--full">
              <label htmlFor={`edit-project-${speech.id}`} className="wsc-label">
                Event / Extra Notes (Optional)
              </label>
              <input
                id={`edit-project-${speech.id}`}
                type="text"
                maxLength={200}
                placeholder="e.g. Club contest, guest talk, external presentation"
                className="wsc-input"
                value={project}
                onChange={e => setProject(e.target.value)}
              />
            </div>
          </div>

          {editError && (
            <p role="alert" className="speech-edit-form__alert">
              {editError}
            </p>
          )}

          <div className="speech-edit-form__actions">
            <button
              type="submit"
              disabled={isPending}
              className="wsc-btn wsc-btn-sm wsc-btn-primary"
            >
              {isPending ? 'Saving…' : 'Save Changes'}
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => setIsEditing(false)}
              className="wsc-btn wsc-btn-sm wsc-btn-ghost"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="speech-card">
            <div className="speech-card__body">
              <div className="speech-card__badges">
                <span className={statusBadge.className}>{statusBadge.label}</span>
                {speech.pathway && (
                  <span className="wsc-tag wsc-tag-gold">
                    {normalizedPathway
                      ? normalizedPathway
                      : speech.pathway.toUpperCase() === GENERAL_PATHWAY_CODE
                        ? 'General'
                        : speech.pathway}
                  </span>
                )}
                {speech.session_role_name && (
                  <span className="wsc-tag">{speech.session_role_name}</span>
                )}
              </div>

              <h3 className={`speech-card__title${isUntitled ? ' speech-card__title--untitled' : ''}`}>
                {isUntitled ? 'Untitled speech — click Edit to add details' : speech.title}
              </h3>

              <div className="speech-card__meta">
                <span>{fmtDate(speech.speech_date)}</span>
                {speech.target_length && <span>· Target: {speech.target_length}</span>}
                {speech.actual_length && <span>· Actual: {speech.actual_length}</span>}
              </div>
            </div>

            <div className="speech-card__actions">
              <button
                type="button"
                onClick={openEdit}
                className="wsc-btn wsc-btn-sm wsc-btn-ghost"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => setShowNotes(s => !s)}
                className={`wsc-btn wsc-btn-sm wsc-btn-ghost${showNotes ? ' speech-btn--active' : ''}`}
              >
                {showNotes ? 'Hide Notes' : hasSavedPrivateNotes ? '🔒 Prep & Reflection' : 'Prep Notes'}
              </button>
              {canDropSlot && speech.meeting_assignment_id && (
                <RemoveSessionSpeechButton assignmentId={speech.meeting_assignment_id} />
              )}
              {!isSessionLinked && <DeleteSpeechButton speechId={speech.id} />}
            </div>
          </div>

          <div className="speech-card__details">
            <span>
              <strong>ASC Level:</strong> {getPathwayLabel(speech.pathway)}
            </span>
            <span>
              <strong>Evaluator:</strong> {speech.evaluator_name || 'Unassigned'}
            </span>
            {speech.chair_intro && (
              <span>
                <strong>Chair Intro / Aim:</strong> {speech.chair_intro}
              </span>
            )}
            {speech.project && (
              <span>
                <strong>Notes:</strong> {speech.project}
              </span>
            )}
            {speech.private_note?.focus_goal && (
              <span className="speech-card__focus-pill">
                🔒 Focus goal: {speech.private_note.focus_goal}
              </span>
            )}
          </div>

          {/* Evaluator feedback (structured E.E.C. or legacy notes) */}
          {(speech.evaluation_strengths ||
            speech.evaluation_improvements ||
            speech.evaluation_next_focus ||
            speech.feedback_notes) && (
            <div className="speech-card__feedback">
              <div className="speech-card__feedback-header">
                <h4 className="speech-card__feedback-heading">
                  Evaluator Feedback
                  {speech.evaluator_name ? ` — ${speech.evaluator_name}` : ''}
                </h4>
                {speech.evaluation_outcome && (
                  <span
                    className={`wsc-tag ${
                      speech.evaluation_outcome === 'passed' ? 'wsc-tag-sage' : 'wsc-tag-gold'
                    }`}
                  >
                    {speech.evaluation_outcome === 'passed' ? 'Passed' : 'Try again'}
                  </span>
                )}
              </div>

              {speech.evaluation_strengths ||
              speech.evaluation_improvements ||
              speech.evaluation_next_focus ? (
                <div className="speech-card__eec">
                  {speech.evaluation_strengths && (
                    <div>
                      <strong>Strengths (Continue):</strong>
                      <p className="speech-card__feedback-body">{speech.evaluation_strengths}</p>
                    </div>
                  )}
                  {speech.evaluation_improvements && (
                    <div>
                      <strong>Improvements (Change):</strong>
                      <p className="speech-card__feedback-body">
                        {speech.evaluation_improvements}
                      </p>
                    </div>
                  )}
                  {speech.evaluation_next_focus && (
                    <div>
                      <strong>Next-Level Focus:</strong>
                      <p className="speech-card__feedback-body">{speech.evaluation_next_focus}</p>
                    </div>
                  )}
                  {speech.feedback_notes &&
                    !speech.feedback_notes.startsWith('Strengths (Continue):') && (
                      <div>
                        <strong>Additional Notes:</strong>
                        <p className="speech-card__feedback-body">{speech.feedback_notes}</p>
                      </div>
                    )}
                </div>
              ) : (
                <p className="speech-card__feedback-body">{speech.feedback_notes}</p>
              )}
            </div>
          )}

          {/* Audience mini-feedback slips */}
          {speech.audience_notes.length > 0 && (
            <div className="speech-card__audience">
              <h4 className="speech-card__feedback-heading">
                Audience Feedback Slips ({speech.audience_notes.length})
              </h4>
              <ul className="speech-audience-list">
                {speech.audience_notes.map(item => (
                  <li key={item.id} className="speech-audience-list__item">
                    <p className="speech-audience-list__note">&ldquo;{item.note}&rdquo;</p>
                    <span className="speech-audience-list__meta">
                      — {item.author_name} · {fmtDate(item.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Collapsible private prep & reflection drawer */}
          {showNotes && (
            <form onSubmit={handleSaveNotes} className="speech-private-drawer">
              <div className="speech-private-drawer__banner">
                🔒 <strong>Private to you only</strong> — evaluators, members, and admins cannot
                see these notes.
              </div>

              <div className="speech-edit-form__field">
                <label htmlFor={`focus-goal-${speech.id}`} className="wsc-label">
                  Single Focus Goal
                </label>
                <input
                  id={`focus-goal-${speech.id}`}
                  type="text"
                  maxLength={200}
                  placeholder="e.g. Hold 2-second pauses, speak without notes"
                  className="wsc-input"
                  value={focusGoal}
                  onChange={e => setFocusGoal(e.target.value)}
                />
              </div>

              <div className="speech-edit-form__field">
                <label htmlFor={`prep-notes-${speech.id}`} className="wsc-label">
                  Prep &amp; Rehearsal Notes
                </label>
                <textarea
                  id={`prep-notes-${speech.id}`}
                  rows={3}
                  maxLength={4000}
                  placeholder="Key points, opening hook, stage movement reminders…"
                  className="wsc-textarea speech-edit-form__textarea"
                  value={prepNotes}
                  onChange={e => setPrepNotes(e.target.value)}
                />
              </div>

              <div className="speech-edit-form__field">
                <label htmlFor={`reflection-notes-${speech.id}`} className="wsc-label">
                  Post-Speech Reflection
                </label>
                <textarea
                  id={`reflection-notes-${speech.id}`}
                  rows={3}
                  maxLength={4000}
                  placeholder="How did it feel? What will you keep or change next time?"
                  className="wsc-textarea speech-edit-form__textarea"
                  value={reflectionNotes}
                  onChange={e => setReflectionNotes(e.target.value)}
                />
              </div>

              {notesError && (
                <p role="alert" className="speech-edit-form__alert">
                  {notesError}
                </p>
              )}

              <div className="speech-edit-form__actions">
                <button
                  type="submit"
                  disabled={isPending}
                  className="wsc-btn wsc-btn-sm wsc-btn-primary"
                >
                  {isPending ? 'Saving…' : 'Save Private Notes'}
                </button>
                {notesSaved && (
                  <span className="speech-feedback-form__saved">✓ Saved privately</span>
                )}
              </div>
            </form>
          )}
        </>
      )}
    </article>
  )
}
