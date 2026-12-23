'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createClient as createBrowserSupabase } from '@/utils/supabase/client'
import { usePwa } from '@/components/pwa/PwaProvider'
import {
  HANDWRITTEN_EVAL_TYPES,
  SPEECH_FILE_TYPES,
  VISIBILITY_OPTIONS,
  formatBytes,
  validateAttachmentMeta,
  type AttachmentKind,
  type MaterialVisibility,
} from '@/lib/speech-uploads'
import {
  confirmAttachmentUpload,
  createAttachmentUploadUrl,
  deleteAttachment,
  saveSpeechMaterials,
} from './actions'
import type { SpeechAttachmentItem, SpeechMaterialItem } from './types'

type SpeechAttachmentsPanelProps = {
  speechId: string
  material: SpeechMaterialItem | null
  attachments: SpeechAttachmentItem[]
}

function getVisibilityBadgeText(visibility: MaterialVisibility): string {
  if (visibility === 'evaluator') return 'Shared with Evaluator'
  if (visibility === 'club') return 'Shared with Club'
  return 'Only me (private)'
}

export async function uploadAttachmentDirect(
  speechId: string,
  kind: AttachmentKind,
  file: File,
): Promise<{ ok: true; attachment: SpeechAttachmentItem } | { ok: false; error: string }> {
  const clientCheck = validateAttachmentMeta(kind, file.name, file.type, file.size)
  if (!clientCheck.ok) return { ok: false, error: clientCheck.error }

  const urlRes = await createAttachmentUploadUrl({
    speechId,
    kind,
    fileName: file.name,
    mimeType: clientCheck.normalizedMime,
    sizeBytes: file.size,
  })
  if (!urlRes.ok || !urlRes.storagePath || !urlRes.token) {
    return { ok: false, error: urlRes.error || 'Could not start upload.' }
  }

  const supabase = createBrowserSupabase()
  const { error: uploadError } = await supabase.storage
    .from('speech-attachments')
    .uploadToSignedUrl(urlRes.storagePath, urlRes.token, file, {
      contentType: clientCheck.normalizedMime,
    })

  if (uploadError) {
    console.error('Signed upload failed:', uploadError)
    return { ok: false, error: 'Upload did not finish. Please check your connection and try again.' }
  }

  const confirmRes = await confirmAttachmentUpload({
    speechId,
    kind,
    storagePath: urlRes.storagePath,
    fileName: urlRes.fileName || clientCheck.sanitizedFileName,
    mimeType: urlRes.mimeType || clientCheck.normalizedMime,
    sizeBytes: file.size,
  })

  if (!confirmRes.ok || !confirmRes.attachment) {
    return { ok: false, error: confirmRes.error || 'File uploaded but could not be attached.' }
  }

  return { ok: true, attachment: confirmRes.attachment }
}

export default function SpeechAttachmentsPanel({
  speechId,
  material,
  attachments,
}: SpeechAttachmentsPanelProps) {
  const router = useRouter()
  const pwa = usePwa()
  const isOffline = pwa?.connectionStatus === 'offline'
  const [isPending, startTransition] = useTransition()
  const [visibility, setVisibility] = useState<MaterialVisibility>(
    material?.visibility ?? 'private',
  )
  const [scriptText, setScriptText] = useState(material?.script_text ?? '')
  const [externalUrl, setExternalUrl] = useState(material?.external_url ?? '')
  const [externalLabel, setExternalLabel] = useState(material?.external_label ?? '')
  const [materialsMsg, setMaterialsMsg] = useState<string | null>(null)
  const [materialsErr, setMaterialsErr] = useState<string | null>(null)

  const [speechUploadErr, setSpeechUploadErr] = useState<string | null>(null)
  const [speechUploadMsg, setSpeechUploadMsg] = useState<string | null>(null)
  const [slipUploadErr, setSlipUploadErr] = useState<string | null>(null)
  const [slipUploadMsg, setSlipUploadMsg] = useState<string | null>(null)
  const [uploadingKind, setUploadingKind] = useState<AttachmentKind | null>(null)

  const speechFiles = attachments.filter(a => a.kind === 'speech_file')
  const handwrittenSlips = attachments.filter(a => a.kind === 'handwritten_eval')

  const effectiveVisibility: MaterialVisibility = material?.visibility ?? 'private'

  function handleSaveMaterials(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setMaterialsErr(null)
    setMaterialsMsg(null)

    const fd = new FormData()
    fd.set('speech_id', speechId)
    fd.set('visibility', visibility)
    fd.set('script_text', scriptText)
    fd.set('external_url', externalUrl)
    fd.set('external_label', externalLabel)

    startTransition(async () => {
      const res = await saveSpeechMaterials(fd)
      if (res.error) {
        setMaterialsErr(res.error)
        return
      }
      setMaterialsMsg('Sharing and material details saved.')
      router.refresh()
      setTimeout(() => setMaterialsMsg(null), 3500)
    })
  }

  async function handleFileSelect(kind: AttachmentKind, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    if (kind === 'speech_file') {
      setSpeechUploadErr(null)
      setSpeechUploadMsg(null)
    } else {
      setSlipUploadErr(null)
      setSlipUploadMsg(null)
    }

    setUploadingKind(kind)
    try {
      const result = await uploadAttachmentDirect(speechId, kind, file)
      if (!result.ok) {
        if (kind === 'speech_file') setSpeechUploadErr(result.error)
        else setSlipUploadErr(result.error)
        return
      }
      if (kind === 'speech_file') setSpeechUploadMsg(`Uploaded "${result.attachment.file_name}".`)
      else setSlipUploadMsg(`Saved slip photo "${result.attachment.file_name}" privately.`)
      router.refresh()
    } catch {
      const fallback = 'Upload failed. Please try again.'
      if (kind === 'speech_file') setSpeechUploadErr(fallback)
      else setSlipUploadErr(fallback)
    } finally {
      setUploadingKind(null)
    }
  }

  function handleDeleteFile(attachmentId: string) {
    const fd = new FormData()
    fd.set('attachment_id', attachmentId)
    startTransition(async () => {
      await deleteAttachment(fd)
      router.refresh()
    })
  }

  return (
    <div className="speech-materials-panel">
      {/* Speech Material (Script / Slides / Link) */}
      <section className="speech-materials-block" aria-label="Speech files and script">
        <div className="speech-materials-block__head">
          <h4>Speech Script, Slides &amp; Recording Link</h4>
          <span
            className={`wsc-tag ${
              effectiveVisibility === 'private'
                ? 'wsc-tag-privacy'
                : effectiveVisibility === 'evaluator'
                  ? 'wsc-tag-sage'
                  : 'wsc-tag-clay'
            }`}
          >
            {getVisibilityBadgeText(effectiveVisibility)}
          </span>
        </div>

        <p className="speech-materials-hint">
          Optional. Everything you upload starts as <strong>Only me (private)</strong> unless you
          choose to share it.
        </p>

        {/* Existing speech files */}
        {speechFiles.length > 0 && (
          <ul className="speech-file-list">
            {speechFiles.map(file => (
              <li key={file.id} className="speech-file-item">
                <div className="speech-file-item__meta">
                  <a
                    href={`/api/speeches/attachments/${file.id}`}
                    className="speech-file-item__link"
                  >
                    {file.file_name}
                  </a>
                  <span className="speech-file-item__size">{formatBytes(file.size_bytes)}</span>
                  {isOffline && (
                    <span className="pwa-inline-badge">Available online</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleDeleteFile(file.id)}
                  aria-label={`Remove file ${file.file_name}`}
                  className="speech-delete-btn"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        {/* File picker */}
        <div className="speech-upload-control">
          <label htmlFor={`speech-file-${speechId}`} className="wsc-btn wsc-btn-sm wsc-btn-ghost speech-upload-label">
            {uploadingKind === 'speech_file' ? 'Uploading…' : 'Upload script or slides'}
          </label>
          <input
            id={`speech-file-${speechId}`}
            type="file"
            className="visually-hidden"
            accept={SPEECH_FILE_TYPES.acceptAttr}
            disabled={uploadingKind !== null}
            onChange={e => handleFileSelect('speech_file', e)}
          />
          <span className="speech-materials-hint">
            PDF, Word (.docx), PowerPoint (.pptx), .txt, or .md — up to 10 MB.
          </span>
        </div>

        {speechUploadErr && (
          <p role="alert" className="speech-edit-form__alert">
            {speechUploadErr}
          </p>
        )}
        {speechUploadMsg && (
          <p role="status" className="speech-feedback-form__saved">
            {speechUploadMsg}
          </p>
        )}

        {/* Visibility + pasted script + external link form */}
        <form onSubmit={handleSaveMaterials} className="speech-materials-form">
          <fieldset className="visibility-fieldset">
            <legend className="wsc-label">Who can view your speech script, slides &amp; link?</legend>
            <div className="visibility-options">
              {VISIBILITY_OPTIONS.map(opt => (
                <label
                  key={opt.value}
                  className={`visibility-option${visibility === opt.value ? ' is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name={`visibility-${speechId}`}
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

          <details className="speech-subdetails">
            <summary className="speech-subdetails__summary">
              Write or paste your speech text (optional)
            </summary>
            <div className="speech-edit-form__field" style={{ marginTop: '0.75rem' }}>
              <label htmlFor={`script-text-${speechId}`} className="wsc-label">
                Speech Script or Outline
              </label>
              <textarea
                id={`script-text-${speechId}`}
                rows={5}
                maxLength={30000}
                className="wsc-textarea speech-edit-form__textarea"
                placeholder="Paste your draft script or talking points here…"
                value={scriptText}
                onChange={e => setScriptText(e.target.value)}
              />
            </div>
          </details>

          <div className="speech-edit-form__grid">
            <div className="speech-edit-form__field">
              <label htmlFor={`external-url-${speechId}`} className="wsc-label">
                Audio / Video Link (optional)
              </label>
              <input
                id={`external-url-${speechId}`}
                type="url"
                className="wsc-input"
                placeholder="https://youtube.com/..."
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={externalUrl}
                onChange={e => setExternalUrl(e.target.value)}
              />
              <span className="speech-materials-hint">
                Unlisted YouTube, Google Drive, or OneDrive link starting with https://.
              </span>
            </div>

            <div className="speech-edit-form__field">
              <label htmlFor={`external-label-${speechId}`} className="wsc-label">
                Link Label (optional)
              </label>
              <input
                id={`external-label-${speechId}`}
                type="text"
                maxLength={120}
                className="wsc-input"
                placeholder="e.g. Practice recording"
                value={externalLabel}
                onChange={e => setExternalLabel(e.target.value)}
              />
            </div>
          </div>

          {materialsErr && (
            <p role="alert" className="speech-edit-form__alert">
              {materialsErr}
            </p>
          )}

          <div className="speech-edit-form__actions">
            <button
              type="submit"
              disabled={isPending}
              className="wsc-btn wsc-btn-sm wsc-btn-primary"
            >
              {isPending ? 'Saving…' : 'Save Sharing & Material'}
            </button>
            {materialsMsg && (
              <span role="status" className="speech-feedback-form__saved">
                ✓ {materialsMsg}
              </span>
            )}
          </div>
        </form>
      </section>

      {/* Handwritten Paper Evaluation Slip Upload (Always Private) */}
      <section className="speech-materials-block" aria-label="Handwritten evaluation slip">
        <div className="speech-materials-block__head">
          <h4>Handwritten Evaluation Slip</h4>
          <span className="wsc-tag wsc-tag-privacy">Private to you</span>
        </div>
        <p className="speech-materials-hint">
          Took home a paper slip from the meeting? Snap a photo or scan it here to keep it safe.
          Only you (and club admins if needed) can see it.
        </p>

        {handwrittenSlips.length > 0 && (
          <ul className="speech-file-list">
            {handwrittenSlips.map(slip => (
              <li key={slip.id} className="speech-file-item">
                <div className="speech-file-item__meta">
                  <a
                    href={`/api/speeches/attachments/${slip.id}?inline=1`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="speech-file-item__link"
                  >
                    View {slip.file_name}
                  </a>
                  <span className="speech-file-item__size">{formatBytes(slip.size_bytes)}</span>
                  {isOffline && (
                    <span className="pwa-inline-badge">Available online</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleDeleteFile(slip.id)}
                  aria-label={`Remove slip ${slip.file_name}`}
                  className="speech-delete-btn"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="speech-upload-control">
          <label
            htmlFor={`slip-file-${speechId}`}
            className="wsc-btn wsc-btn-sm wsc-btn-ghost speech-upload-label"
          >
            {uploadingKind === 'handwritten_eval'
              ? 'Uploading photo…'
              : 'Upload photo of paper slip'}
          </label>
          <input
            id={`slip-file-${speechId}`}
            type="file"
            className="visually-hidden"
            accept={HANDWRITTEN_EVAL_TYPES.acceptAttr}
            disabled={uploadingKind !== null}
            onChange={e => handleFileSelect('handwritten_eval', e)}
          />
          <span className="speech-materials-hint">
            JPG, PNG, WebP, HEIC photo or PDF scan — up to 10 MB.
          </span>
        </div>

        {slipUploadErr && (
          <p role="alert" className="speech-edit-form__alert">
            {slipUploadErr}
          </p>
        )}
        {slipUploadMsg && (
          <p role="status" className="speech-feedback-form__saved">
            {slipUploadMsg}
          </p>
        )}
      </section>
    </div>
  )
}
