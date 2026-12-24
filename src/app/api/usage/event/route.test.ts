import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const recordUsageEventsMock = vi.fn().mockResolvedValue(undefined)
const getUserMock = vi.fn()
const singleMock = vi.fn()

vi.mock('@/lib/usage/server', () => ({
  recordUsageEvents: (...args: unknown[]) => recordUsageEventsMock(...args),
}))

vi.mock('@/utils/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: getUserMock },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: singleMock,
        }),
      }),
    }),
  }),
}))

import { POST } from './route'

function makeRequest(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest('https://club.example/api/usage/event', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      host: 'club.example',
      origin: 'https://club.example',
      'sec-fetch-site': 'same-origin',
      'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('POST /api/usage/event', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getUserMock.mockResolvedValue({ data: { user: null } })
    singleMock.mockResolvedValue({ data: { is_admin: false } })
  })

  it('rejects cross-site requests with 403', async () => {
    const res = await POST(
      makeRequest(
        { events: [{ scope: 'public', event_type: 'public_visit' }] },
        { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      ),
    )
    expect(res.status).toBe(403)
    expect(recordUsageEventsMock).not.toHaveBeenCalled()
  })

  it('returns 204 silently for bots and prefetch requests', async () => {
    const resBot = await POST(
      makeRequest(
        { events: [{ scope: 'public', event_type: 'public_visit' }] },
        { 'user-agent': 'Googlebot/2.1' },
      ),
    )
    expect(resBot.status).toBe(204)

    const resPrefetch = await POST(
      makeRequest(
        { events: [{ scope: 'public', event_type: 'public_visit' }] },
        { 'next-router-prefetch': '1' },
      ),
    )
    expect(resPrefetch.status).toBe(204)
    expect(recordUsageEventsMock).not.toHaveBeenCalled()
  })

  it('rejects invalid JSON and invalid event payloads with 400', async () => {
    expect((await POST(makeRequest('{bad-json'))).status).toBe(400)
    expect(
      (await POST(makeRequest({ events: [{ scope: 'portal', event_type: 'login_success' }] }))).status,
    ).toBe(400)
    expect(recordUsageEventsMock).not.toHaveBeenCalled()
  })

  it('records valid public events without requiring authentication', async () => {
    const res = await POST(
      makeRequest({
        events: [
          {
            scope: 'public',
            actor_role: 'admin', // spoofed — must be forced to 'public'
            event_type: 'public_page_view',
            dimension_key: 'page',
            dimension_value: 'home',
          },
        ],
      }),
    )
    expect(res.status).toBe(204)
    expect(recordUsageEventsMock).toHaveBeenCalledWith([
      {
        scope: 'public',
        actor_role: 'public',
        event_type: 'public_page_view',
        dimension_key: 'page',
        dimension_value: 'home',
        delta: 1,
      },
    ])
  })

  it('returns 401 for unauthenticated portal-only events', async () => {
    const res = await POST(
      makeRequest({ events: [{ scope: 'portal', event_type: 'portal_visit' }] }),
    )
    expect(res.status).toBe(401)
    expect(recordUsageEventsMock).not.toHaveBeenCalled()
  })

  it('derives portal actor_role from profiles.is_admin instead of client payload', async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: 'u1' } } })
    singleMock.mockResolvedValue({ data: { is_admin: true } })

    const res = await POST(
      makeRequest({
        events: [
          {
            scope: 'portal',
            actor_role: 'member', // spoofed — server must record 'admin'
            event_type: 'portal_visit',
            dimension_key: 'surface',
            dimension_value: 'installed_app',
          },
        ],
      }),
    )
    expect(res.status).toBe(204)
    expect(recordUsageEventsMock).toHaveBeenCalledWith([
      {
        scope: 'portal',
        actor_role: 'admin',
        event_type: 'portal_visit',
        dimension_key: 'surface',
        dimension_value: 'installed_app',
        delta: 1,
      },
    ])
  })
})
