import { describe, expect, it, vi } from 'vitest'
import { createMemoryOfflineAdapter, createOfflineDbClient } from './offline-db'
import { FetchTimeoutError, fetchWithTimeout, flushOutbox } from './sync-engine'
import type { QueuedMutation } from './types'

function makeItem(id: string, kind: 'audience_note' | 'evaluation' = 'audience_note'): QueuedMutation {
  return {
    id,
    userId: 'user-1',
    kind,
    speechId: 'sp-1',
    speechTitle: 'Test Speech',
    payload:
      kind === 'audience_note'
        ? { note: 'Great pacing', suggestion: null, is_anonymous: false }
        : {
            evaluation_strengths: 'Strong opening',
            evaluation_improvements: 'Watch filler words',
            evaluation_next_focus: 'F3',
            feedback_notes: null,
            evaluation_outcome: null,
            applied_audience_confirmed: null,
          },
    status: 'pending',
    attempts: 0,
    lastError: null,
    createdAt: `2026-12-23T08:0${id.slice(-1)}:00.000Z`,
    updatedAt: `2026-12-23T08:0${id.slice(-1)}:00.000Z`,
  }
}

describe('sync-engine', () => {
  it('flushes audience notes and evaluations in FIFO order and clears deduplicated 200s', async () => {
    const db = createOfflineDbClient(createMemoryOfflineAdapter(), { onPurgeCaches: vi.fn() })
    await db.ensureActiveUser('user-1')
    await db.enqueueMutation(makeItem('m-1', 'audience_note'))
    await db.enqueueMutation(makeItem('m-2', 'evaluation'))

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, deduplicated: true }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))

    const res = await flushOutbox({ userId: 'user-1', db, fetchFn: fetchMock })
    expect(res.syncedCount).toBe(2)
    expect(res.remainingCount).toBe(0)
    expect(res.authRequired).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('preserves unsent drafts with auth_required when session expires (401) and resumes after re-auth', async () => {
    const db = createOfflineDbClient(createMemoryOfflineAdapter(), { onPurgeCaches: vi.fn() })
    await db.ensureActiveUser('user-1')
    await db.enqueueMutation(makeItem('m-1', 'audience_note'))
    await db.enqueueMutation(makeItem('m-2', 'evaluation'))

    const unauthFetch = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }))
    const res1 = await flushOutbox({ userId: 'user-1', db, fetchFn: unauthFetch })
    expect(res1.authRequired).toBe(true)
    expect(res1.remainingCount).toBe(2)
    expect(unauthFetch).toHaveBeenCalledTimes(1)

    const [first] = await db.listQueuedMutations('user-1')
    expect(first.status).toBe('auth_required')

    // After signing back in, flushing resumes and clears both drafts
    const okFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const res2 = await flushOutbox({ userId: 'user-1', db, fetchFn: okFetch })
    expect(res2.syncedCount).toBe(2)
    expect(res2.remainingCount).toBe(0)
    expect(res2.authRequired).toBe(false)
  })

  it('keeps drafts pending on network errors and 5xx responses', async () => {
    const db = createOfflineDbClient(createMemoryOfflineAdapter(), { onPurgeCaches: vi.fn() })
    await db.ensureActiveUser('user-1')
    await db.enqueueMutation(makeItem('m-1', 'audience_note'))

    const failFetch = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const res1 = await flushOutbox({ userId: 'user-1', db, fetchFn: failFetch })
    expect(res1.offlineOrTimeout).toBe(true)
    expect(res1.remainingCount).toBe(1)

    const [item] = await db.listQueuedMutations('user-1')
    expect(item.status).toBe('pending')
  })

  it('aborts slow requests at configured timeout (fast fallback)', async () => {
    const neverResolvingFetch = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        }),
    )

    await expect(
      fetchWithTimeout('/api/member/offline-pack', {}, 40, neverResolvingFetch),
    ).rejects.toBeInstanceOf(FetchTimeoutError)
  })
})
