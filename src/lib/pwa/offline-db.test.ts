import { describe, expect, it, vi } from 'vitest'
import { createMemoryOfflineAdapter, createOfflineDbClient } from './offline-db'
import type { OfflineMeetingPack, QueuedMutation } from './types'

function makePack(userId: string, isAdmin = false): OfflineMeetingPack {
  return {
    version: 1,
    syncedAt: '2026-12-23T08:00:00.000Z',
    userId,
    isAdmin,
    fullName: `User ${userId}`,
    upcomingMeetings: [],
    mySpeeches: [],
    evaluatingSpeeches: [],
    clubSpeeches: [],
    roles: [],
    adminMeetings: isAdmin ? [] : null,
  }
}

function makeMutation(id: string, userId: string, note = 'Great speech!'): QueuedMutation {
  return {
    id,
    userId,
    kind: 'audience_note',
    speechId: 'sp-1',
    speechTitle: 'Opening Remarks',
    speakerName: 'Alice',
    payload: { note, suggestion: null, is_anonymous: false },
    status: 'pending',
    attempts: 0,
    lastError: null,
    createdAt: '2026-12-23T08:01:00.000Z',
    updatedAt: '2026-12-23T08:01:00.000Z',
  }
}

describe('offline-db', () => {
  it('scopes packs and outbox to the active user and purges on account switch', async () => {
    const onPurgeCaches = vi.fn()
    const db = createOfflineDbClient(createMemoryOfflineAdapter(), { onPurgeCaches })

    const first = await db.ensureActiveUser('user-a')
    expect(first.switched).toBe(false)

    await db.saveMeetingPack(makePack('user-a', true))
    await db.enqueueMutation(makeMutation('m-1', 'user-a'))
    expect(await db.getMeetingPack('user-a')).not.toBeNull()
    expect(await db.listQueuedMutations('user-a')).toHaveLength(1)

    // Switching to user-b wipes user-a's pack, outbox, and pinned PDF caches
    const switched = await db.ensureActiveUser('user-b')
    expect(switched.switched).toBe(true)
    expect(onPurgeCaches).toHaveBeenCalledTimes(1)
    expect(await db.getActiveUserId()).toBe('user-b')
    expect(await db.getMeetingPack('user-a')).toBeNull()
    expect(await db.listQueuedMutations('user-a')).toHaveLength(0)
    expect(await db.getActiveMeetingPack()).toBeNull()
  })

  it('prevents enqueuing drafts for a different user than active', async () => {
    const db = createOfflineDbClient(createMemoryOfflineAdapter(), { onPurgeCaches: vi.fn() })
    await db.ensureActiveUser('user-a')
    await expect(db.enqueueMutation(makeMutation('m-2', 'user-b'))).rejects.toThrow(
      /different signed-in user/i,
    )
  })

  it('supports editing and discarding queued drafts', async () => {
    const db = createOfflineDbClient(createMemoryOfflineAdapter(), { onPurgeCaches: vi.fn() })
    await db.ensureActiveUser('user-a')
    await db.enqueueMutation(makeMutation('m-1', 'user-a', 'Initial note'))

    await db.updateQueuedMutation('m-1', 'user-a', (cur) => ({
      ...cur,
      payload: { note: 'Edited note', suggestion: 'Try a pause', is_anonymous: true },
    }))

    const [updated] = await db.listQueuedMutations('user-a')
    expect(updated.payload).toEqual({
      note: 'Edited note',
      suggestion: 'Try a pause',
      is_anonymous: true,
    })

    await db.deleteQueuedMutation('m-1', 'user-a')
    expect(await db.listQueuedMutations('user-a')).toHaveLength(0)
  })

  it('clears all data and purges caches on logout', async () => {
    const onPurgeCaches = vi.fn()
    const db = createOfflineDbClient(createMemoryOfflineAdapter(), { onPurgeCaches })
    await db.ensureActiveUser('user-a')
    await db.saveMeetingPack(makePack('user-a'))
    await db.enqueueMutation(makeMutation('m-1', 'user-a'))

    await db.clearAllUserOfflineData()
    expect(onPurgeCaches).toHaveBeenCalledTimes(1)
    expect(await db.getActiveUserId()).toBeNull()
    expect(await db.getActiveMeetingPack()).toBeNull()
    expect(await db.listQueuedMutations('user-a')).toHaveLength(0)
  })
})
