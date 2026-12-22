import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  createServiceClient: vi.fn(),
}))

vi.mock('@/utils/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/utils/supabase/service', () => ({ createServiceClient: mocks.createServiceClient }))

import { GET } from './route'

function makeRequest(slug: string) {
  return new NextRequest(`http://localhost:3100/api/guides/${slug}/captions`)
}

describe('GET /api/guides/[slug]/captions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects invalid and path-traversal slugs with 404', async () => {
    const res = await GET(makeRequest('../secret'), {
      params: Promise.resolve({ slug: '../secret' }),
    })
    expect(res.status).toBe(404)
    expect(mocks.createClient).not.toHaveBeenCalled()
  })

  it('rejects unauthenticated requests with 401', async () => {
    mocks.createClient.mockResolvedValueOnce({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
    })

    const res = await GET(makeRequest('full-tour'), {
      params: Promise.resolve({ slug: 'full-tour' }),
    })
    expect(res.status).toBe(401)
    expect(mocks.createServiceClient).not.toHaveBeenCalled()
  })

  it('serves WebVTT captions with safe headers for authenticated users', async () => {
    const sampleVtt = 'WEBVTT\n\n1\n00:00:03.000 --> 00:00:06.000\nWelcome to the club.\n'
    mocks.createClient.mockResolvedValueOnce({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
    })
    mocks.createServiceClient.mockReturnValueOnce({
      storage: {
        from: vi.fn(() => ({
          download: vi.fn().mockResolvedValue({
            data: new Blob([sampleVtt], { type: 'text/vtt' }),
            error: null,
          }),
        })),
      },
    })

    const res = await GET(makeRequest('01-logging-in-and-profile'), {
      params: Promise.resolve({ slug: '01-logging-in-and-profile' }),
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/vtt; charset=utf-8')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(await res.text()).toBe(sampleVtt)
  })
})
