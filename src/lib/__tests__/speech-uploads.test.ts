import { describe, expect, it } from 'vitest'
import {
  MAX_ATTACHMENT_BYTES,
  formatBytes,
  sanitizeFileName,
  validateAttachmentMeta,
  validateExternalMediaUrl,
} from '../speech-uploads'

describe('speech upload helpers', () => {
  it('sanitizes filenames against path traversal and unsafe characters', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd')
    expect(sanitizeFileName('C:\\Users\\Sam\\My Script (v2)!.pdf')).toBe('My Script _v2__.pdf')
    expect(sanitizeFileName('.hidden.txt')).toBe('hidden.txt')
  })

  it('validates allowed speech files and rejects unsafe or oversized files', () => {
    expect(
      validateAttachmentMeta('speech_file', 'speech.pdf', 'application/pdf', 2048),
    ).toEqual({
      ok: true,
      sanitizedFileName: 'speech.pdf',
      normalizedMime: 'application/pdf',
    })

    // Browser quirk: markdown sometimes comes through as text/plain or empty MIME
    expect(
      validateAttachmentMeta('speech_file', 'notes.md', 'text/plain', 512),
    ).toEqual({
      ok: true,
      sanitizedFileName: 'notes.md',
      normalizedMime: 'text/markdown',
    })

    expect(
      validateAttachmentMeta('speech_file', 'slides.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 4096).ok,
    ).toBe(true)

    expect(
      validateAttachmentMeta('speech_file', 'virus.exe', 'application/x-msdownload', 1024).ok,
    ).toBe(false)

    expect(
      validateAttachmentMeta('speech_file', 'spoofed.pdf', 'text/html', 1024).ok,
    ).toBe(false)

    expect(
      validateAttachmentMeta('speech_file', 'huge.pdf', 'application/pdf', MAX_ATTACHMENT_BYTES + 1).ok,
    ).toBe(false)
  })

  it('validates handwritten evaluation slip images and PDFs', () => {
    expect(
      validateAttachmentMeta('handwritten_eval', 'slip.jpg', 'image/jpeg', 150000).ok,
    ).toBe(true)
    expect(
      validateAttachmentMeta('handwritten_eval', 'slip.heic', '', 150000),
    ).toEqual({
      ok: true,
      sanitizedFileName: 'slip.heic',
      normalizedMime: 'image/heic',
    })
    expect(
      validateAttachmentMeta('handwritten_eval', 'script.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 2048).ok,
    ).toBe(false)
  })

  it('validates external media URLs strictly as https://', () => {
    expect(validateExternalMediaUrl('')).toEqual({ ok: true, url: null })
    expect(validateExternalMediaUrl('https://youtu.be/abc123')).toEqual({
      ok: true,
      url: 'https://youtu.be/abc123',
    })
    expect(validateExternalMediaUrl('http://youtu.be/abc123').ok).toBe(false)
    expect(validateExternalMediaUrl('javascript:alert(1)').ok).toBe(false)
    expect(validateExternalMediaUrl('data:text/html,hi').ok).toBe(false)
    expect(validateExternalMediaUrl('https://user:pass@example.com/video').ok).toBe(false)
  })

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2 KB')
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB')
  })
})
