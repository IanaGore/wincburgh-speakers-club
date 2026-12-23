import { describe, expect, it } from 'vitest'
import { isPinnableRolePdfUrl } from './pinned-pdfs'

describe('isPinnableRolePdfUrl', () => {
  it('allows public Supabase site-media role resource URLs', () => {
    expect(
      isPinnableRolePdfUrl(
        'https://abcxyz.supabase.co/storage/v1/object/public/site-media/roles/chair-guide.pdf',
      ),
    ).toBe(true)
    expect(
      isPinnableRolePdfUrl(
        'http://localhost:54321/storage/v1/object/public/site-media/roles/timekeeper.pdf',
      ),
    ).toBe(true)
  })

  it('rejects private speech attachments, video guides, and unsafe schemes', () => {
    expect(isPinnableRolePdfUrl('/api/speeches/attachments/123')).toBe(false)
    expect(
      isPinnableRolePdfUrl('https://portal.example.com/api/speeches/attachments/123'),
    ).toBe(false)
    expect(isPinnableRolePdfUrl('/api/guides/intro/captions')).toBe(false)
    expect(isPinnableRolePdfUrl('javascript:alert(1)')).toBe(false)
    expect(isPinnableRolePdfUrl('https://evil.example.com/storage/v1/object/private/x.pdf')).toBe(
      false,
    )
    expect(
      isPinnableRolePdfUrl(
        'http://insecure.example.com/storage/v1/object/public/site-media/roles/a.pdf',
      ),
    ).toBe(false)
  })
})
