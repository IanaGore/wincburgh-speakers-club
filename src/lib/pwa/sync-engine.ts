import type { OfflineDbClient } from './offline-db'
import type { QueuedMutation } from './types'

export const DEFAULT_FAST_TIMEOUT_MS = 3500
export const SUBMIT_TIMEOUT_MS = 7000

export class FetchTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Request timed out after ${timeoutMs}ms`)
    this.name = 'FetchTimeoutError'
  }
}

export function isNetworkOrTimeoutError(err: unknown): boolean {
  if (err instanceof FetchTimeoutError) return true
  if (err instanceof DOMException && err.name === 'AbortError') return true
  if (err instanceof TypeError) return true
  if (err instanceof Error) {
    const msg = err.message.toLowerCase()
    return (
      msg.includes('failed to fetch') ||
      msg.includes('network') ||
      msg.includes('timed out') ||
      msg.includes('timeout') ||
      msg.includes('load failed')
    )
  }
  return false
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_FAST_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  // Chain external signal if caller provided one
  if (init.signal) {
    if (init.signal.aborted) {
      controller.abort()
    } else {
      init.signal.addEventListener('abort', () => controller.abort(), { once: true })
    }
  }

  try {
    return await fetchFn(input, { ...init, signal: controller.signal })
  } catch (err) {
    if (controller.signal.aborted && !init.signal?.aborted) {
      throw new FetchTimeoutError(timeoutMs)
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

export async function raceWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new FetchTimeoutError(timeoutMs)), timeoutMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

export interface FlushOutboxResult {
  syncedCount: number
  authRequired: boolean
  failedCount: number
  remainingCount: number
  offlineOrTimeout: boolean
}

export async function flushOutbox(params: {
  userId: string
  db: OfflineDbClient
  fetchFn?: typeof fetch
  timeoutMs?: number
  syncUrl?: string
}): Promise<FlushOutboxResult> {
  const {
    userId,
    db,
    fetchFn = fetch,
    timeoutMs = SUBMIT_TIMEOUT_MS,
    syncUrl = '/api/member/offline-sync',
  } = params

  const items = await db.listQueuedMutations(userId)
  let syncedCount = 0
  let authRequired = false
  let failedCount = 0
  let offlineOrTimeout = false

  for (const item of items) {
    // Only skip permanently failed items? No, let manual/auto sync retry failed only if not auth-blocked;
    // keep failed items untouched if user hasn't edited them unless they were pending/syncing/auth_required.
    if (item.status === 'failed') {
      failedCount += 1
      continue
    }

    await db.updateQueuedMutation(item.id, userId, (cur: QueuedMutation) => ({
      ...cur,
      status: 'syncing',
      attempts: cur.attempts + 1,
      updatedAt: new Date().toISOString(),
    }))

    try {
      const response = await fetchWithTimeout(
        syncUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: item.kind,
            speechId: item.speechId,
            payload: item.payload,
          }),
        },
        timeoutMs,
        fetchFn,
      )

      if (response.ok) {
        await db.deleteQueuedMutation(item.id, userId)
        syncedCount += 1
        continue
      }

      if (response.status === 401) {
        authRequired = true
        await db.updateQueuedMutation(item.id, userId, (cur) => ({
          ...cur,
          status: 'auth_required',
          lastError: 'Your session expired. Sign back in to send your saved draft.',
          updatedAt: new Date().toISOString(),
        }))
        // Stop flushing remaining items until signed back in
        break
      }

      if (response.status >= 500) {
        offlineOrTimeout = true
        await db.updateQueuedMutation(item.id, userId, (cur) => ({
          ...cur,
          status: 'pending',
          lastError: 'Temporary server issue — will retry automatically.',
          updatedAt: new Date().toISOString(),
        }))
        break
      }

      // Client validation / forbidden / not found (400/403/404)
      let errorMsg = 'Could not send draft. Please review and try again.'
      try {
        const body = (await response.json()) as { error?: string }
        if (body?.error) errorMsg = body.error
      } catch {
        // Keep default message
      }
      failedCount += 1
      await db.updateQueuedMutation(item.id, userId, (cur) => ({
        ...cur,
        status: 'failed',
        lastError: errorMsg,
        updatedAt: new Date().toISOString(),
      }))
    } catch {
      offlineOrTimeout = true
      await db.updateQueuedMutation(item.id, userId, (cur) => ({
        ...cur,
        status: 'pending',
        lastError: 'Waiting for connection…',
        updatedAt: new Date().toISOString(),
      }))
      break
    }
  }

  const remaining = await db.listQueuedMutations(userId)
  return {
    syncedCount,
    authRequired,
    failedCount,
    remainingCount: remaining.length,
    offlineOrTimeout,
  }
}

export function formatLastSynced(isoString: string | null): string {
  if (!isoString) return 'Not yet synced'
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return 'Recently'
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}
