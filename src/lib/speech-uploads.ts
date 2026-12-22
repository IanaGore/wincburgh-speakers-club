export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024 // 10 MB

export type AttachmentKind = 'speech_file' | 'handwritten_eval'

export const VISIBILITY_OPTIONS = [
  {
    value: 'private',
    label: 'Only me (private)',
    description: 'Drafts, notes, or scripts only you can view.',
  },
  {
    value: 'evaluator',
    label: 'Me + my Evaluator',
    description: 'Let your assigned evaluator read this before or after the meeting.',
  },
  {
    value: 'club',
    label: 'Shared with club members',
    description: 'Logged-in club members can read or download this material.',
  },
] as const

export type MaterialVisibility = typeof VISIBILITY_OPTIONS[number]['value']

export function isValidVisibility(value: string | null | undefined): value is MaterialVisibility {
  return value === 'private' || value === 'evaluator' || value === 'club'
}

export function getVisibilityLabel(value: string | null | undefined): string {
  return VISIBILITY_OPTIONS.find(o => o.value === value)?.label ?? 'Only me (private)'
}

type AllowedTypeSpec = {
  extensions: readonly string[]
  mimes: readonly string[]
  defaultMimeByExt: Record<string, string>
  acceptAttr: string
  friendlyList: string
}

export const SPEECH_FILE_TYPES: AllowedTypeSpec = {
  extensions: ['.pdf', '.docx', '.txt', '.md', '.pptx'],
  mimes: [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
  defaultMimeByExt: {
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  acceptAttr:
    '.pdf,.docx,.txt,.md,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.presentationml.presentation',
  friendlyList: 'PDF, Word (.docx), PowerPoint (.pptx), plain text (.txt), or Markdown (.md)',
}

export const HANDWRITTEN_EVAL_TYPES: AllowedTypeSpec = {
  extensions: ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.pdf'],
  mimes: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'application/pdf',
  ],
  defaultMimeByExt: {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
    '.pdf': 'application/pdf',
  },
  acceptAttr: 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.pdf',
  friendlyList: 'photo (JPG, PNG, WebP, HEIC) or PDF scan',
}

export function getTypeSpecForKind(kind: AttachmentKind): AllowedTypeSpec {
  return kind === 'handwritten_eval' ? HANDWRITTEN_EVAL_TYPES : SPEECH_FILE_TYPES
}

function getLowerExtension(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? ''
  const dotIdx = base.lastIndexOf('.')
  if (dotIdx <= 0) return ''
  return base.slice(dotIdx).toLowerCase()
}

export function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() ?? 'file'
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')

  if (!cleaned) return 'attachment'
  if (cleaned.length <= 180) return cleaned

  const dotIdx = cleaned.lastIndexOf('.')
  if (dotIdx > 0 && cleaned.length - dotIdx <= 10) {
    const ext = cleaned.slice(dotIdx)
    const stem = cleaned.slice(0, 180 - ext.length)
    return `${stem}${ext}`
  }
  return cleaned.slice(0, 180)
}

export type AttachmentValidationResult =
  | { ok: true; sanitizedFileName: string; normalizedMime: string }
  | { ok: false; error: string }

export function validateAttachmentMeta(
  kind: AttachmentKind,
  fileName: string,
  mimeType: string,
  sizeBytes: number,
): AttachmentValidationResult {
  if (kind !== 'speech_file' && kind !== 'handwritten_eval') {
    return { ok: false, error: 'Unsupported attachment category.' }
  }

  const sanitizedFileName = sanitizeFileName(fileName)
  if (!sanitizedFileName || sanitizedFileName === 'attachment') {
    return { ok: false, error: 'Please choose a file with a valid name and extension.' }
  }

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: 'That file appears to be empty.' }
  }

  if (sizeBytes > MAX_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error: `File is too large (${formatBytes(sizeBytes)}). Please upload a file of 10 MB or smaller.`,
    }
  }

  const spec = getTypeSpecForKind(kind)
  const ext = getLowerExtension(sanitizedFileName)
  if (!ext || !spec.extensions.includes(ext)) {
    return {
      ok: false,
      error: `Unsupported file type. Allowed: ${spec.friendlyList}.`,
    }
  }

  const trimmedMime = mimeType.trim().toLowerCase()
  const fallbackMime = spec.defaultMimeByExt[ext]

  // Browsers sometimes report empty MIME or text/plain for .md files; reject explicitly spoofed unrelated MIMEs.
  const isAcceptableMd =
    ext === '.md' &&
    (!trimmedMime || trimmedMime === 'text/plain' || trimmedMime === 'text/markdown' || trimmedMime === 'application/octet-stream')
  const isAcceptableHeic =
    (ext === '.heic' || ext === '.heif') &&
    (!trimmedMime || trimmedMime === 'image/heic' || trimmedMime === 'image/heif' || trimmedMime === 'application/octet-stream')
  const isAcceptableEmptyOrGeneric =
    !trimmedMime && Boolean(fallbackMime)

  let normalizedMime: string
  if (isAcceptableMd) {
    normalizedMime = 'text/markdown'
  } else if (isAcceptableHeic) {
    normalizedMime = ext === '.heif' ? 'image/heif' : 'image/heic'
  } else if (spec.mimes.includes(trimmedMime)) {
    normalizedMime = trimmedMime
  } else if (isAcceptableEmptyOrGeneric) {
    normalizedMime = fallbackMime
  } else {
    return {
      ok: false,
      error: `Unsupported file format (${trimmedMime || 'unknown'}). Allowed: ${spec.friendlyList}.`,
    }
  }

  return {
    ok: true,
    sanitizedFileName,
    normalizedMime,
  }
}

export type ExternalUrlValidationResult =
  | { ok: true; url: string | null }
  | { ok: false; error: string }

export function validateExternalMediaUrl(raw: string | null | undefined): ExternalUrlValidationResult {
  const trimmed = raw?.trim() ?? ''
  if (!trimmed) return { ok: true, url: null }
  if (trimmed.length > 1000) {
    return { ok: false, error: 'The link is too long (maximum 1,000 characters).' }
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, error: 'Please paste a full web link starting with https://.' }
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'For safety, links must start with https://.' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Please remove any username or password from the link.' }
  }

  return { ok: true, url: parsed.href }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  const mb = kb / 1024
  return `${mb.toFixed(1)} MB`
}

export function isInlinePreviewableMime(mimeType: string): boolean {
  return (
    mimeType === 'application/pdf' ||
    mimeType === 'image/jpeg' ||
    mimeType === 'image/png' ||
    mimeType === 'image/webp'
  )
}
