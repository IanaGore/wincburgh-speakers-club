'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  APPLIED_CONFIRMATION_STATES,
  APPLIED_PURPOSES,
  GENERAL_PATHWAY_CODE,
  GENERAL_PATHWAY_LABEL,
  getAppliedConfirmationLabel,
  getAppliedPurposeLabel,
  getPathwayLabel,
  getPathwayOptGroups,
  getPathwayShortLabel,
  isAppliedCode,
  normalizePathwayCode,
} from '@/lib/pathways'
import { getVisibilityLabel } from '@/lib/speech-uploads'
import { markFeedbackSeen, savePrivateNotes, updateSpeech } from './actions'
import DeleteSpeechButton from './DeleteSpeechButton'
import RemoveSessionSpeechButton from './RemoveSessionSpeechButton'
import SpeechAttachmentsPanel from './SpeechAttachmentsPanel'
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
  const [showFiles, setShowFiles] = useState(false)
  const [isPending, startTransition] = useTransition()
  const [editError, setEditError] = useState<string | null>(null)
  const [notesError, setNotesError] = useState<string | null>(null)
  const [notesSaved, setNotesSaved] = useState(false)

  // Edit form controlled state
  const [title, setTitle] = useState(speech.title === 'Untitled Speech' ? '' : speech.title)
  const [speechDate, setSpeechDate] = useState(speech.speech_date ?? '')
  const [pathway, setPathway] = useState(speech.pathway ?? '')
  const [appliedPurpose, setAppliedPurpose] = useState(speech.applied_purpose ?? '')
  const [appliedObjective, setAppliedObjective] = useState(speech.applied_objective ?? '')
  const [appliedConfirmed, setAppliedConfirmed] = useState(
    speech.applied_audience_confirmed ?? 'pending',
  )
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

  const evalData = speech.evaluation
  const hasEvaluation = Boolean(speech.evaluated_at || evalData)
  const isSessionLinked = Boolean(speech.meeting_assignment_id)
  const canDropSlot =
    isSessionLinked && (!speech.speech_date || speech.speech_date >= todayIso)
  const isUntitled = !speech.title.trim() || speech.title.trim() === 'Untitled Speech'
  const statusBadge = getStatusBadge(speech, todayIso)
  const displayTitle = isUntitled ? 'Untitled speech' : speech.title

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

  const unreadEval = Boolean(evalData && !evalData.speaker_seen_at)
  const unreadSlipsCount = speech.audience_notes.filter(n => !n.speaker_seen_at).length
  const totalUnread = (unreadEval ? 1 : 0) + unreadSlipsCount
  const attachmentCount = speech.attachments.length
  const visibility = speech.material?.visibility ?? 'private'
  const appliedPurposeLabel = getAppliedPurposeLabel(speech.applied_purpose)

  function openEdit() {
    setTitle(speech.title === 'Untitled Speech' ? '' : speech.title)
    setSpeechDate(speech.speech_date ?? '')
    setPathway(speech.pathway ?? '')
    setAppliedPurpose(speech.applied_purpose ?? '')
    setAppliedObjective(speech.applied_objective ?? '')
    setAppliedConfirmed(speech.applied_audience_confirmed ?? 'pending')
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
    fd.set('applied_purpose', appliedPurpose)
    fd.set('applied_objective', appliedObjective)
    fd.set('applied_audience_confirmed', appliedConfirmed)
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

  function handleMarkRead() {
    startTransition(async () => {
      await markFeedbackSeen(speech.id)
      router.refresh()
    })
  }

  return (
    <article
      id={`speech-${speech.id}`}
      className={`wsc-card speech-entry${totalUnread > 0 ? ' speech-entry--unread' : ''}`}
    >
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
                ASC Pathway / Level
              </label>
              <select
                id={`edit-pathway-${speech.id}`}
                className="wsc-input"
                value={pathway}
                onChange={e => setPathway(e.target.value)}
              >
                <option value="">Select ASC level…</option>
                {getPathwayOptGroups().map(group => (
                  <optgroup key={group.label} label={group.label}>
                    {group.options.map(item => (
                      <option key={item.code} value={item.code}>
                        {item.code} — {item.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <optgroup label="Other">
                  <option value={GENERAL_PATHWAY_CODE}>{GENERAL_PATHWAY_LABEL}</option>
                  {isCustomLegacyPathway && <option value={pathway}>{pathway}</option>}
                </optgroup>
              </select>
            </div>

            {isAppliedCode(pathway) && (
              <div className="applied-fields-box speech-edit-form__field--full">
                <p className="applied-fields-box__title">Applied Public Speaking details</p>
                <div className="speech-edit-form__grid">
                  <div className="speech-edit-form__field">
                    <label htmlFor={`edit-purpose-${speech.id}`} className="wsc-label">
                      Speech Purpose
                    </label>
                    <select
                      id={`edit-purpose-${speech.id}`}
                      className="wsc-input"
                      value={appliedPurpose}
                      onChange={e => setAppliedPurpose(e.target.value)}
                    >
                      <option value="">Choose purpose…</option>
                      {APPLIED_PURPOSES.map(p => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="speech-edit-form__field">
                    <label htmlFor={`edit-confirmed-${speech.id}`} className="wsc-label">
                      Audience Confirmation
                    </label>
                    <select
                      id={`edit-confirmed-${speech.id}`}
                      className="wsc-input"
                      value={appliedConfirmed}
                      onChange={e => setAppliedConfirmed(e.target.value)}
                    >
                      {APPLIED_CONFIRMATION_STATES.map(s => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="speech-edit-form__field speech-edit-form__field--full">
                    <label htmlFor={`edit-objective-${speech.id}`} className="wsc-label">
                      Measurable Objective
                    </label>
                    <input
                      id={`edit-objective-${speech.id}`}
                      type="text"
                      maxLength={500}
                      className="wsc-input"
                      placeholder="What should the audience think, feel, or do?"
                      value={appliedObjective}
                      onChange={e => setAppliedObjective(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="speech-edit-form__field">
              <label htmlFor={`edit-target-${speech.id}`} className="wsc-label">
                Planned Length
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
                  Linked Club Meeting (Optional)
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
                Short Intro / Aim for the Chairperson
              </label>
              <textarea
                id={`edit-chair-${speech.id}`}
                rows={2}
                maxLength={500}
                placeholder="One or two sentences the Chairperson can read when introducing you…"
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
                    {getPathwayShortLabel(speech.pathway)}
                  </span>
                )}
                {speech.session_role_name && (
                  <span className="wsc-tag">{speech.session_role_name}</span>
                )}
                {appliedPurposeLabel && (
                  <span className="wsc-tag wsc-tag-clay">{appliedPurposeLabel}</span>
                )}
                {isAppliedCode(speech.pathway) && speech.applied_audience_confirmed && (
                  <span
                    className={`wsc-tag ${
                      speech.applied_audience_confirmed === 'confirmed'
                        ? 'wsc-tag-sage'
                        : 'wsc-tag-gold'
                    }`}
                  >
                    {getAppliedConfirmationLabel(speech.applied_audience_confirmed)}
                  </span>
                )}
                {totalUnread > 0 && (
                  <span className="wsc-tag wsc-tag-clay">
                    {totalUnread} new feedback
                  </span>
                )}
              </div>

              <h3 className={`speech-card__title${isUntitled ? ' speech-card__title--untitled' : ''}`}>
                {isUntitled ? 'Untitled speech — tap Edit to add details' : speech.title}
              </h3>

              <div className="speech-card__meta">
                <span>{fmtDate(speech.speech_date)}</span>
                {speech.target_length && <span> · Planned: {speech.target_length}</span>}
                {speech.actual_length && <span> · Actual: {speech.actual_length}</span>}
              </div>
            </div>

            <div className="speech-card__actions">
              <button
                type="button"
                onClick={openEdit}
                aria-label={`Edit speech: ${displayTitle}`}
                className="wsc-btn wsc-btn-sm wsc-btn-ghost"
              >
                Edit
              </button>
              <button
                type="button"
                aria-expanded={showFiles}
                onClick={() => setShowFiles(f => !f)}
                className={`wsc-btn wsc-btn-sm wsc-btn-ghost${showFiles ? ' speech-btn--active' : ''}`}
              >
                {showFiles
                  ? 'Hide Uploads'
                  : attachmentCount > 0 || speech.material?.external_url || speech.material?.script_text
                    ? `Uploads (${attachmentCount || 1})`
                    : 'Uploads & Slips'}
              </button>
              <button
                type="button"
                aria-expanded={showNotes}
                onClick={() => setShowNotes(s => !s)}
                className={`wsc-btn wsc-btn-sm wsc-btn-ghost${showNotes ? ' speech-btn--active' : ''}`}
              >
                {showNotes
                  ? 'Hide Notes'
                  : hasSavedPrivateNotes
                    ? 'Private Notes'
                    : 'Prep Notes'}
              </button>
              {canDropSlot && speech.meeting_assignment_id && (
                <RemoveSessionSpeechButton assignmentId={speech.meeting_assignment_id} />
              )}
              {!isSessionLinked && <DeleteSpeechButton speechId={speech.id} />}
            </div>
          </div>

          <div className="speech-card__details">
            <span>
              <strong>Pathway:</strong> {getPathwayLabel(speech.pathway)}
            </span>
            <span>
              <strong>Evaluator:</strong> {speech.evaluator_name || 'Unassigned'}
            </span>
            <span>
              <strong>Files sharing:</strong> {getVisibilityLabel(visibility)}
            </span>
            {speech.applied_objective && (
              <span>
                <strong>Objective:</strong> {speech.applied_objective}
              </span>
            )}
            {speech.chair_intro && (
              <span>
                <strong>Intro for Chair:</strong> {speech.chair_intro}
              </span>
            )}
            {speech.project && (
              <span>
                <strong>Notes:</strong> {speech.project}
              </span>
            )}
            {speech.private_note?.focus_goal && (
              <span className="speech-card__focus-pill">
                Private goal: {speech.private_note.focus_goal}
              </span>
            )}
          </div>

          {/* Evaluator feedback (isolated in speech_evaluations — strictly private to speaker + evaluator) */}
          {evalData && (
            <div className="speech-card__feedback">
              <div className="speech-card__feedback-header">
                <h4 className="speech-card__feedback-heading">
                  Evaluator Feedback
                  {speech.evaluator_name ? ` — ${speech.evaluator_name}` : ''}
                </h4>
                <div className="speech-card__feedback-badges">
                  <span className="wsc-tag wsc-tag-privacy">Private to you</span>
                  {evalData.outcome && (
                    <span
                      className={`wsc-tag ${
                        evalData.outcome === 'passed' ? 'wsc-tag-sage' : 'wsc-tag-gold'
                      }`}
                    >
                      {evalData.outcome === 'passed' ? 'Passed' : 'Try again'}
                    </span>
                  )}
                  {totalUnread > 0 && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={handleMarkRead}
                      className="wsc-btn wsc-btn-sm wsc-btn-ghost"
                    >
                      Mark as read
                    </button>
                  )}
                </div>
              </div>

              <div className="speech-card__eec">
                {evalData.strengths && (
                  <div>
                    <strong>What worked well (Continue):</strong>
                    <p className="speech-card__feedback-body">{evalData.strengths}</p>
                  </div>
                )}
                {evalData.improvements && (
                  <div>
                    <strong>Suggestions to try next (Change):</strong>
                    <p className="speech-card__feedback-body">{evalData.improvements}</p>
                  </div>
                )}
                {evalData.next_focus && (
                  <div>
                    <strong>Next-speech focus:</strong>
                    <p className="speech-card__feedback-body">{evalData.next_focus}</p>
                  </div>
                )}
                {evalData.additional_notes && (
                  <div>
                    <strong>Additional notes:</strong>
                    <p className="speech-card__feedback-body">{evalData.additional_notes}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Audience encouragement notes (strictly speaker-private) */}
          {speech.audience_notes.length > 0 && (
            <div className="speech-card__audience">
              <div className="speech-card__feedback-header">
                <h4 className="speech-card__feedback-heading">
                  Notes from Fellow Members ({speech.audience_notes.length})
                </h4>
                <div className="speech-card__feedback-badges">
                  <span className="wsc-tag wsc-tag-privacy">Private to you</span>
                  {!evalData && unreadSlipsCount > 0 && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={handleMarkRead}
                      className="wsc-btn wsc-btn-sm wsc-btn-ghost"
                    >
                      Mark as read
                    </button>
                  )}
                </div>
              </div>
              <ul className="speech-audience-list">
                {speech.audience_notes.map(item => (
                  <li key={item.id} className="speech-audience-list__item">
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
                      {!item.speaker_seen_at ? ' · New' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Collapsible speech uploads, sharing controls & handwritten slip upload */}
          {showFiles && (
            <SpeechAttachmentsPanel
              speechId={speech.id}
              material={speech.material}
              attachments={speech.attachments}
            />
          )}

          {/* Collapsible private prep & reflection drawer */}
          {showNotes && (
            <form onSubmit={handleSaveNotes} className="speech-private-drawer">
              <div className="speech-private-drawer__banner">
                <strong>Private to you only</strong> — evaluators, other members, and admins cannot
                read these rehearsal notes.
              </div>

              <div className="speech-edit-form__field">
                <label htmlFor={`focus-goal-${speech.id}`} className="wsc-label">
                  One Practice Goal for This Speech
                </label>
                <input
                  id={`focus-goal-${speech.id}`}
                  type="text"
                  maxLength={200}
                  placeholder="e.g. Hold a 2-second pause after key lines"
                  className="wsc-input"
                  value={focusGoal}
                  onChange={e => setFocusGoal(e.target.value)}
                />
              </div>

              <div className="speech-edit-form__field">
                <label htmlFor={`prep-notes-${speech.id}`} className="wsc-label">
                  Preparation &amp; Rehearsal Notes
                </label>
                <textarea
                  id={`prep-notes-${speech.id}`}
                  rows={3}
                  maxLength={4000}
                  placeholder="Key points, opening line, movement reminders…"
                  className="wsc-textarea speech-edit-form__textarea"
                  value={prepNotes}
                  onChange={e => setPrepNotes(e.target.value)}
                />
              </div>

              <div className="speech-edit-form__field">
                <label htmlFor={`reflection-notes-${speech.id}`} className="wsc-label">
                  How Did It Go? (Your Reflection)
                </label>
                <textarea
                  id={`reflection-notes-${speech.id}`}
                  rows={3}
                  maxLength={4000}
                  placeholder="How did it feel? What would you keep or change next time?"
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
                  <span role="status" className="speech-feedback-form__saved">
                    ✓ Saved privately
                  </span>
                )}
              </div>
            </form>
          )}
        </>
      )}
    </article>
  )
}
