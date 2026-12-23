import { clearPinnedPdfs } from './pinned-pdfs'
import type { OfflineMeetingPack, QueuedMutation } from './types'

export const OFFLINE_DB_NAME = 'wsc-portal-offline'
export const OFFLINE_DB_VERSION = 1

export const META_STORE = 'meta'
export const PACKS_STORE = 'packs'
export const OUTBOX_STORE = 'outbox'

const ACTIVE_USER_KEY = 'activeUser'

export interface OfflineStorageAdapter {
  getMeta(key: string): Promise<string | null>
  setMeta(key: string, value: string): Promise<void>
  deleteMeta(key: string): Promise<void>
  getPack(userId: string): Promise<OfflineMeetingPack | null>
  setPack(pack: OfflineMeetingPack): Promise<void>
  deleteAllPacks(): Promise<void>
  listOutbox(userId: string): Promise<QueuedMutation[]>
  putOutbox(item: QueuedMutation): Promise<void>
  getOutboxItem(id: string): Promise<QueuedMutation | null>
  deleteOutboxItem(id: string): Promise<void>
  deleteAllOutbox(): Promise<void>
}

export interface OfflineDbHooks {
  onPurgeCaches?: () => Promise<void> | void
}

function defaultPurgeCaches() {
  void clearPinnedPdfs()
  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_USER_CACHES' })
  }
}

function openNativeDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment'))
      return
    }
    const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains(PACKS_STORE)) {
        db.createObjectStore(PACKS_STORE, { keyPath: 'userId' })
      }
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        const outbox = db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' })
        outbox.createIndex('userId', 'userId', { unique: false })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'))
  })
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return openNativeDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(storeName, mode)
        const store = tx.objectStore(storeName)
        let reqResult: T | undefined

        const req = fn(store)
        if (req) {
          req.onsuccess = () => {
            reqResult = req.result
          }
          req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
        }

        tx.oncomplete = () => {
          db.close()
          resolve(reqResult)
        }
        tx.onerror = () => {
          db.close()
          reject(tx.error ?? new Error('IndexedDB transaction failed'))
        }
      }),
  )
}

export function createIndexedDbAdapter(): OfflineStorageAdapter {
  return {
    async getMeta(key) {
      const row = await runTx<{ key: string; value: string } | undefined>(
        META_STORE,
        'readonly',
        (s) => s.get(key),
      )
      return row?.value ?? null
    },
    async setMeta(key, value) {
      await runTx(META_STORE, 'readwrite', (s) => s.put({ key, value }))
    },
    async deleteMeta(key) {
      await runTx(META_STORE, 'readwrite', (s) => s.delete(key))
    },
    async getPack(userId) {
      const row = await runTx<OfflineMeetingPack | undefined>(PACKS_STORE, 'readonly', (s) =>
        s.get(userId),
      )
      return row ?? null
    },
    async setPack(pack) {
      await runTx(PACKS_STORE, 'readwrite', (s) => s.put(pack))
    },
    async deleteAllPacks() {
      await runTx(PACKS_STORE, 'readwrite', (s) => s.clear())
    },
    async listOutbox(userId) {
      const all =
        (await runTx<QueuedMutation[]>(OUTBOX_STORE, 'readonly', (s) => s.getAll())) ?? []
      return all
        .filter((item) => item.userId === userId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    },
    async putOutbox(item) {
      await runTx(OUTBOX_STORE, 'readwrite', (s) => s.put(item))
    },
    async getOutboxItem(id) {
      const row = await runTx<QueuedMutation | undefined>(OUTBOX_STORE, 'readonly', (s) =>
        s.get(id),
      )
      return row ?? null
    },
    async deleteOutboxItem(id) {
      await runTx(OUTBOX_STORE, 'readwrite', (s) => s.delete(id))
    },
    async deleteAllOutbox() {
      await runTx(OUTBOX_STORE, 'readwrite', (s) => s.clear())
    },
  }
}

export function createMemoryOfflineAdapter(): OfflineStorageAdapter {
  const meta = new Map<string, string>()
  const packs = new Map<string, OfflineMeetingPack>()
  const outbox = new Map<string, QueuedMutation>()

  return {
    async getMeta(key) {
      return meta.get(key) ?? null
    },
    async setMeta(key, value) {
      meta.set(key, value)
    },
    async deleteMeta(key) {
      meta.delete(key)
    },
    async getPack(userId) {
      const found = packs.get(userId)
      return found ? structuredClone(found) : null
    },
    async setPack(pack) {
      packs.set(pack.userId, structuredClone(pack))
    },
    async deleteAllPacks() {
      packs.clear()
    },
    async listOutbox(userId) {
      return Array.from(outbox.values())
        .filter((item) => item.userId === userId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((item) => structuredClone(item))
    },
    async putOutbox(item) {
      outbox.set(item.id, structuredClone(item))
    },
    async getOutboxItem(id) {
      const found = outbox.get(id)
      return found ? structuredClone(found) : null
    },
    async deleteOutboxItem(id) {
      outbox.delete(id)
    },
    async deleteAllOutbox() {
      outbox.clear()
    },
  }
}

export interface OfflineDbClient {
  ensureActiveUser(userId: string): Promise<{ switched: boolean }>
  getActiveUserId(): Promise<string | null>
  saveMeetingPack(pack: OfflineMeetingPack): Promise<void>
  getMeetingPack(userId: string): Promise<OfflineMeetingPack | null>
  getActiveMeetingPack(): Promise<OfflineMeetingPack | null>
  enqueueMutation(item: QueuedMutation): Promise<void>
  listQueuedMutations(userId: string): Promise<QueuedMutation[]>
  updateQueuedMutation(
    id: string,
    userId: string,
    updater: (existing: QueuedMutation) => QueuedMutation,
  ): Promise<QueuedMutation | null>
  deleteQueuedMutation(id: string, userId: string): Promise<void>
  clearAllUserOfflineData(): Promise<void>
}

export function createOfflineDbClient(
  adapter: OfflineStorageAdapter,
  hooks: OfflineDbHooks = {},
): OfflineDbClient {
  const purgeCaches = hooks.onPurgeCaches ?? defaultPurgeCaches

  return {
    async ensureActiveUser(userId: string) {
      const previous = await adapter.getMeta(ACTIVE_USER_KEY)
      if (previous && previous !== userId) {
        await adapter.deleteAllPacks()
        await adapter.deleteAllOutbox()
        await purgeCaches()
        await adapter.setMeta(ACTIVE_USER_KEY, userId)
        return { switched: true }
      }
      if (!previous) {
        await adapter.setMeta(ACTIVE_USER_KEY, userId)
      }
      return { switched: false }
    },

    async getActiveUserId() {
      return adapter.getMeta(ACTIVE_USER_KEY)
    },

    async saveMeetingPack(pack: OfflineMeetingPack) {
      await adapter.setMeta(ACTIVE_USER_KEY, pack.userId)
      await adapter.setPack(pack)
    },

    async getMeetingPack(userId: string) {
      const active = await adapter.getMeta(ACTIVE_USER_KEY)
      if (active && active !== userId) return null
      return adapter.getPack(userId)
    },

    async getActiveMeetingPack() {
      const active = await adapter.getMeta(ACTIVE_USER_KEY)
      if (!active) return null
      return adapter.getPack(active)
    },

    async enqueueMutation(item: QueuedMutation) {
      const active = await adapter.getMeta(ACTIVE_USER_KEY)
      if (active && active !== item.userId) {
        throw new Error('Cannot enqueue draft for a different signed-in user.')
      }
      if (!active) {
        await adapter.setMeta(ACTIVE_USER_KEY, item.userId)
      }
      await adapter.putOutbox(item)
    },

    async listQueuedMutations(userId: string) {
      return adapter.listOutbox(userId)
    },

    async updateQueuedMutation(id, userId, updater) {
      const existing = await adapter.getOutboxItem(id)
      if (!existing || existing.userId !== userId) return null
      const updated = updater(existing)
      if (updated.userId !== userId) {
        throw new Error('Cannot reassign queued draft to another user.')
      }
      await adapter.putOutbox(updated)
      return updated
    },

    async deleteQueuedMutation(id, userId) {
      const existing = await adapter.getOutboxItem(id)
      if (!existing || existing.userId !== userId) return
      await adapter.deleteOutboxItem(id)
    },

    async clearAllUserOfflineData() {
      await adapter.deleteAllPacks()
      await adapter.deleteAllOutbox()
      await adapter.deleteMeta(ACTIVE_USER_KEY)
      await purgeCaches()
    },
  }
}

let browserDbInstance: OfflineDbClient | null = null

export function getOfflineDb(): OfflineDbClient {
  if (!browserDbInstance) {
    browserDbInstance = createOfflineDbClient(createIndexedDbAdapter())
  }
  return browserDbInstance
}
