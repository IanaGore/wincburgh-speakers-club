'use client'

import { useEffect, useId, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  APPLIED_CONFIRMATION_STATES,
  APPLIED_PURPOSES,
  GENERAL_PATHWAY_CODE,
  GENERAL_PATHWAY_LABEL,
  getPathwayOptGroups,
  isAppliedCode,
} from '@/lib/pathways'
import {
  SPEECH_FILE_TYPES,
  VISIBILITY_OPTIONS,
  validateAttachmentMeta,
  type MaterialVisibility,
} from '@/lib/speech-uploads'
import { createSpeech } from './actions'
import { uploadAttachmentDirect } from './SpeechAttachmentsPanel'
import { fmtDate, type MeetingOption, type MemberOption } from './types'

type AddSpeechModalProps = {
  open: boolean
  onClose: () => void
  meetings: MeetingOption[]
  evaluatorOptions: MemberOption[]
  defaultDate: string
  defaultPathway?: string
}

export default function AddSpeechModal({
  open,
  onClose,
  meetings,
  evaluatorOptions,
  defaultDate,
  defaultPathway = '',
}: AddSpeechModalProps) {
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const onCloseRef = useRef(onClose)

  const [isPending, startTransition] = useTransition()
  const [title, setTitle] = useState('')
  const [speechDate, setSpeechDate] = useState(defaultDate)
  const [pathway, setPathway] = useState(defaultPathway)
  const [appliedPurpose, setAppliedPurpose] = useState('')
  const [appliedObjective, setAppliedObjective] = useState('')
  const [appliedConfirmed, setAppliedConfirmed] = useState('pending')
  const [targetLength, setTargetLength] = useState('6 - 8 minutes')
  const [actualLength, setActualLength] = useState('')
  const [meetingId, setMeetingId] = useState('')
  const [evaluatorId, setEvaluatorId] = useState('')
  const [chairIntro, setChairIntro] = useState('')
  const [project, setProject] = useState('')
  const [focusGoal, setFocusGoal] = useState('')
  const [visibility, setVisibility] = useState<MaterialVisibility>('private')
  const [scriptText, setScriptText] = useState('')
  const [externalUrl, setExternalUrl] = useState('')
  const [externalLabel, setExternalLabel] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [uploadStatus, setUploadStatus] = useState<string | null>(null)

  const isApplied = isAppliedCode(pathway)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setError(null)
      setUploadStatus(null)
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    function handleClose() {
      if (!dialog) return
      dialog.returnValue = ''
      onCloseRef.current()
    }

    dialog.addEventListener('close', handleClose)

    // Light-dismiss fallback for browsers without <dialog closedby="any">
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

  function resetForm() {
    setTitle('')
    setSpeechDate(defaultDate)
    setPathway(defaultPathway)
    setAppliedPurpose('')
    setAppliedObjective('')
    setAppliedConfirmed('pending')
    setTargetLength('6 - 8 minutes')
    setActualLength('')
    setMeetingId('')
    setEvaluatorId('')
    setChairIntro('')
    setProject('')
    setFocusGoal('')
    setVisibility('private')
    setScriptText('')
    setExternalUrl('')
    setExternalLabel('')
    setSelectedFile(null)
    setError(null)
    setUploadStatus(null)
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null)
    const file = e.target.files?.[0] ?? null
    if (!file) {
      setSelectedFile(null)
      return
    }
    const check = validateAttachmentMeta('speech_file', file.name, file.type, file.size)
    if (!check.ok) {
      setSelectedFile(null)
      setError(check.error)
      e.target.value = ''
      return
    }
    setSelectedFile(file)
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setUploadStatus(null)

    const fd = new FormData()
    fd.set('title', title)
    fd.set('speech_date', speechDate)
    fd.set('pathway', pathway)
    fd.set('applied_purpose', appliedPurpose)
    fd.set('applied_objective', appliedObjective)
    fd.set('applied_audience_confirmed', appliedConfirmed)
    fd.set('target_length', targetLength)
    fd.set('actual_length', actualLength)
    fd.set('meeting_id', meetingId)
    fd.set('evaluator_id', evaluatorId)
    fd.set('chair_intro', chairIntro)
    fd.set('project', project)
    fd.set('focus_goal', focusGoal)
    fd.set('visibility', visibility)
    fd.set('script_text', scriptText)
    fd.set('external_url', externalUrl)
    fd.set('external_label', externalLabel)

    startTransition(async () => {
      try {
        const res = await createSpeech(fd)
        if (res.error || !res.speechId) {
          setError(res.error || 'Could not save your speech. Please check the fields and try again.')
          return
        }

        if (selectedFile) {
          setUploadStatus('Uploading your attached file…')
          const uploadRes = await uploadAttachmentDirect(res.speechId, 'speech_file', selectedFile)
          if (!uploadRes.ok) {
            setError(
              `Speech saved, but the file could not be uploaded: ${uploadRes.error} You can add it from My Speeches.`,
            )
            router.refresh()
            return
          }
        }

        resetForm()
        dialogRef.current?.close()
        router.push(`/member/speeches?tab=speeches&logged=${encodeURIComponent(title.trim())}`)
        router.refresh()
      } catch {
        setError('Could not save your speech. Please try again.')
      }
    })
  }

  return (
    <dialog
      ref={dialogRef}
      className="speech-modal"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="speech-modal__header">
        <div>
          <h1 id={titleId} className="speech-modal__title">
            Add a Speech
          </h1>
          <p className="speech-modal__subtitle">
            Start with just the basics — you can always add extra details or upload notes later.
          </p>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="wsc-btn wsc-btn-sm wsc-btn-ghost speech-modal__close"
          aria-label="Close Add a Speech form"
        >
          Close
        </button>
      </div>

      <form onSubmit={handleSubmit} className="speeches-form">
        {/* ── 3 Essential Fields Upfront ── */}
        <div className="speeches-form__field">
          <label className="wsc-label" htmlFor="modal-speech-title">
            Speech Title <span aria-hidden="true">*</span>
          </label>
          <input
            id="modal-speech-title"
            name="title"
            type="text"
            required
            autoFocus
            maxLength={200}
            className="wsc-input"
            placeholder="e.g. My First Boat Trip"
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
        </div>

        <div className="speeches-form__field">
          <label className="wsc-label" htmlFor="modal-speech-date">
            Speech Date <span aria-hidden="true">*</span>
          </label>
          <input
            id="modal-speech-date"
            name="speech_date"
            type="date"
            required
            className="wsc-input"
            aria-describedby="modal-date-help"
            value={speechDate}
            onChange={e => setSpeechDate(e.target.value)}
          />
          <span id="modal-date-help" className="speech-form-help">
            Pick the meeting date (or an approximate date for an older speech).
          </span>
        </div>

        <div className="speeches-form__field">
          <label className="wsc-label" htmlFor="modal-speech-pathway">
            ASC Pathway / Level
          </label>
          <select
            id="modal-speech-pathway"
            name="pathway"
            className="wsc-input"
            value={pathway}
            onChange={e => setPathway(e.target.value)}
          >
            <option value="">Choose a pathway level (optional)…</option>
            {getPathwayOptGroups().map(group => (
              <optgroup key={group.label} label={group.label}>
                {group.options.map(opt => (
                  <option key={opt.code} value={opt.code}>
                    {opt.code} — {opt.name}
                  </option>
                ))}
              </optgroup>
            ))}
            <optgroup label="Other">
              <option value={GENERAL_PATHWAY_CODE}>{GENERAL_PATHWAY_LABEL}</option>
            </optgroup>
          </select>
        </div>

        {/* Conditional Applied Public Speaking Fields */}
        {isApplied && (
          <div className="applied-fields-box">
            <p className="applied-fields-box__title">Applied Public Speaking details</p>
            <div className="speeches-form__field">
              <label className="wsc-label" htmlFor="modal-applied-purpose">
                Speech Purpose
              </label>
              <select
                id="modal-applied-purpose"
                name="applied_purpose"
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

            <div className="speeches-form__field">
              <label className="wsc-label" htmlFor="modal-applied-objective">
                What do you want the audience to think, feel, or do?
              </label>
              <input
                id="modal-applied-objective"
                name="applied_objective"
                type="text"
                maxLength={500}
                className="wsc-input"
                placeholder="e.g. Persuade at least half the room to try cold-water swimming"
                value={appliedObjective}
                onChange={e => setAppliedObjective(e.target.value)}
              />
            </div>

            <div className="speeches-form__field">
              <label className="wsc-label" htmlFor="modal-applied-confirmed">
                Audience confirmation (show of hands / vote)
              </label>
              <select
                id="modal-applied-confirmed"
                name="applied_audience_confirmed"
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
          </div>
        )}

        {/* ── Progressive Disclosure for Optional Details ── */}
        <details className="speech-modal__optional">
          <summary className="speech-modal__optional-summary">
            Add optional details (evaluator, timing, script upload, Chair intro)
          </summary>

          <div className="speech-modal__optional-body">
            <div className="speech-edit-form__grid">
              <div className="speeches-form__field">
                <label className="wsc-label" htmlFor="modal-target-length">
                  Planned Length
                </label>
                <input
                  id="modal-target-length"
                  type="text"
                  maxLength={50}
                  className="wsc-input"
                  value={targetLength}
                  onChange={e => setTargetLength(e.target.value)}
                />
              </div>

              <div className="speeches-form__field">
                <label className="wsc-label" htmlFor="modal-actual-length">
                  Actual Time (if given)
                </label>
                <input
                  id="modal-actual-length"
                  type="text"
                  maxLength={50}
                  className="wsc-input"
                  placeholder="e.g. 6m 45s"
                  value={actualLength}
                  onChange={e => setActualLength(e.target.value)}
                />
              </div>
            </div>

            <div className="speech-edit-form__grid">
              <div className="speeches-form__field">
                <label className="wsc-label" htmlFor="modal-meeting">
                  Club Meeting
                </label>
                <select
                  id="modal-meeting"
                  className="wsc-input"
                  value={meetingId}
                  onChange={e => setMeetingId(e.target.value)}
                >
                  <option value="">None / external speech</option>
                  {meetings.map(m => (
                    <option key={m.id} value={m.id}>
                      {fmtDate(m.meeting_date)}
                      {m.theme ? ` — ${m.theme}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="speeches-form__field">
                <label className="wsc-label" htmlFor="modal-evaluator">
                  Evaluator
                </label>
                <select
                  id="modal-evaluator"
                  className="wsc-input"
                  value={evaluatorId}
                  onChange={e => setEvaluatorId(e.target.value)}
                >
                  <option value="">Not assigned yet</option>
                  {evaluatorOptions.map(member => (
                    <option key={member.id} value={member.id}>
                      {member.full_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="speeches-form__field">
              <label className="wsc-label" htmlFor="modal-chair-intro">
                Short Intro / Aim for the Chairperson
              </label>
              <textarea
                id="modal-chair-intro"
                rows={2}
                maxLength={500}
                className="wsc-textarea speech-edit-form__textarea"
                placeholder="One or two sentences the Chairperson can read before your speech."
                value={chairIntro}
                onChange={e => setChairIntro(e.target.value)}
              />
            </div>

            <div className="speeches-form__field">
              <label className="wsc-label" htmlFor="modal-project">
                Event or Extra Notes
              </label>
              <input
                id="modal-project"
                type="text"
                maxLength={200}
                className="wsc-input"
                placeholder="e.g. Club contest, guest talk"
                value={project}
                onChange={e => setProject(e.target.value)}
              />
            </div>

            <div className="speeches-form__field">
              <label className="wsc-label" htmlFor="modal-focus-goal">
                Private Practice Goal (only you see this)
              </label>
              <input
                id="modal-focus-goal"
                type="text"
                maxLength={200}
                className="wsc-input"
                placeholder="e.g. Pause before my main point"
                value={focusGoal}
                onChange={e => setFocusGoal(e.target.value)}
              />
            </div>

            <hr className="speech-modal__divider" />

            <div className="speeches-form__field">
              <label className="wsc-label" htmlFor="modal-file">
                Upload Script or Slides (optional)
              </label>
              <input
                id="modal-file"
                type="file"
                className="wsc-input speech-file-input"
                accept={SPEECH_FILE_TYPES.acceptAttr}
                onChange={handleFileChange}
              />
              <span className="speech-form-help">
                PDF, Word (.docx), PowerPoint (.pptx), .txt, or .md — up to 10 MB.
                {selectedFile ? ` Ready to upload: ${selectedFile.name}.` : ''}
              </span>
            </div>

            <div className="speeches-form__field">
              <label className="wsc-label" htmlFor="modal-script-text">
                Or Write / Paste Script Text (optional)
              </label>
              <textarea
                id="modal-script-text"
                rows={4}
                maxLength={30000}
                className="wsc-textarea speech-edit-form__textarea"
                placeholder="Paste your draft script or talking points…"
                value={scriptText}
                onChange={e => setScriptText(e.target.value)}
              />
            </div>

            <div className="speech-edit-form__grid">
              <div className="speeches-form__field">
                <label className="wsc-label" htmlFor="modal-external-url">
                  Recording Link (optional)
                </label>
                <input
                  id="modal-external-url"
                  type="url"
                  className="wsc-input"
                  placeholder="https://youtube.com/..."
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={externalUrl}
                  onChange={e => setExternalUrl(e.target.value)}
                />
              </div>

              <div className="speeches-form__field">
                <label className="wsc-label" htmlFor="modal-external-label">
                  Link Label (optional)
                </label>
                <input
                  id="modal-external-label"
                  type="text"
                  maxLength={120}
                  className="wsc-input"
                  placeholder="e.g. Video recording"
                  value={externalLabel}
                  onChange={e => setExternalLabel(e.target.value)}
                />
              </div>
            </div>

            <fieldset className="visibility-fieldset">
              <legend className="wsc-label">Who can view uploaded script, slides &amp; link?</legend>
              <div className="visibility-options">
                {VISIBILITY_OPTIONS.map(opt => (
                  <label
                    key={opt.value}
                    className={`visibility-option${visibility === opt.value ? ' is-selected' : ''}`}
                  >
                    <input
                      type="radio"
                      name="modal-visibility"
                      value={opt.value}
                      checked={visibility === opt.value}
                      onChange={() => setVisibility(opt.value)}
                    />
                    <span className="visibility-option__text">
                      <strong>{opt.label}</strong>
                      <span className="visibility-option__desc">{opt.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </details>

        {error && (
          <p role="alert" className="speech-edit-form__alert">
            {error}
          </p>
        )}
        {uploadStatus && (
          <p role="status" className="speech-form-help">
            {uploadStatus}
          </p>
        )}

        <div className="speech-modal__actions">
          <button
            type="button"
            disabled={isPending}
            onClick={() => dialogRef.current?.close()}
            className="wsc-btn wsc-btn-ghost"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isPending}
            className="wsc-btn wsc-btn-primary"
          >
            {isPending ? 'Saving…' : 'Save Speech'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
