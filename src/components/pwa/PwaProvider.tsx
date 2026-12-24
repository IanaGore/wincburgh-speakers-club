'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { getOfflineDb } from '@/lib/pwa/offline-db'
import { detectInstallPlatform, detectIsStandalone } from '@/lib/pwa/platform'
import { classifyOs } from '@/lib/usage/classify'
import {
  bufferOfflineUsageEvents,
  flushOfflineUsageBuffer,
  recordInstallOnce,
  sendUsageEvents,
} from '@/lib/usage/client'
import PortalUsageTracker from '@/components/usage/PortalUsageTracker'
import {
  DEFAULT_FAST_TIMEOUT_MS,
  fetchWithTimeout,
  flushOutbox,
  isNetworkOrTimeoutError,
} from '@/lib/pwa/sync-engine'
import type {
  AudienceNotePayload,
  ConnectionStatus,
  EvaluationPayload,
  OfflineMeetingPack,
  PlatformInstallMode,
  QueuedMutation,
} from '@/lib/pwa/types'
import PendingSyncDrawer from './PendingSyncDrawer'
import './pwa.css'

const DISMISS_BANNER_KEY = 'wsc_pwa_install_banner_dismissed'

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export interface PwaContextValue {
  userId: string
  isAdmin: boolean
  connectionStatus: ConnectionStatus
  isOnline: boolean
  lastSyncedAt: string | null
  pendingItems: QueuedMutation[]
  isSyncing: boolean
  installPlatform: PlatformInstallMode
  isStandalone: boolean
  canPromptInstall: boolean
  isBannerDismissed: boolean
  triggerInstall: () => Promise<boolean>
  dismissBanner: () => void
  openPendingDrawer: () => void
  closePendingDrawer: () => void
  refreshPack: () => Promise<void>
  syncNow: () => Promise<void>
  enqueueAudienceNote: (params: {
    speechId: string
    speechTitle: string
    speakerName?: string | null
    payload: AudienceNotePayload
  }) => Promise<void>
  enqueueEvaluation: (params: {
    speechId: string
    speechTitle: string
    speakerName?: string | null
    payload: EvaluationPayload
  }) => Promise<void>
  editQueuedItem: (
    id: string,
    payload: AudienceNotePayload | EvaluationPayload,
  ) => Promise<void>
  discardQueuedItem: (id: string) => Promise<void>
  clearOfflineDataForLogout: () => Promise<void>
}

const PwaContext = createContext<PwaContextValue | null>(null)

export function usePwa(): PwaContextValue | null {
  return useContext(PwaContext)
}

function makeQueueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export default function PwaProvider({
  userId,
  isAdmin,
  children,
}: {
  userId: string
  isAdmin: boolean
  fullName?: string | null
  children: React.ReactNode
}) {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('online')
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const [pendingItems, setPendingItems] = useState<QueuedMutation[]>([])
  const [isSyncing, setIsSyncing] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [isStandalone, setIsStandalone] = useState(false)
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [installPlatform, setInstallPlatform] = useState<PlatformInstallMode>('unsupported')
  const [isBannerDismissed, setIsBannerDismissed] = useState(true)

  const syncingRef = useRef(false)

  const loadPending = useCallback(async () => {
    try {
      const items = await getOfflineDb().listQueuedMutations(userId)
      setPendingItems(items)
    } catch {
      // Ignore IndexedDB unavailable errors (e.g. strict private browsing)
    }
  }, [userId])

  const refreshPack = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setConnectionStatus('offline')
      return
    }
    try {
      const res = await fetchWithTimeout(
        '/api/member/offline-pack',
        { method: 'GET', credentials: 'same-origin' },
        DEFAULT_FAST_TIMEOUT_MS + 2000,
      )
      if (!res.ok) {
        if (res.status >= 500) setConnectionStatus('slow')
        return
      }
      const pack = (await res.json()) as OfflineMeetingPack
      await getOfflineDb().saveMeetingPack(pack)
      setLastSyncedAt(pack.syncedAt)
      setConnectionStatus('online')
    } catch (err) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionStatus('offline')
      } else if (isNetworkOrTimeoutError(err)) {
        setConnectionStatus('slow')
      }
    }
  }, [])

  const syncNow = useCallback(async () => {
    if (syncingRef.current) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setConnectionStatus('offline')
      return
    }
    syncingRef.current = true
    setIsSyncing(true)
    try {
      const result = await flushOutbox({ userId, db: getOfflineDb() })
      await loadPending()
      if (result.offlineOrTimeout) {
        setConnectionStatus(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'slow',
        )
      } else {
        setConnectionStatus('online')
      }
      if (result.syncedCount > 0) {
        void sendUsageEvents([
          {
            scope: 'portal',
            event_type: 'offline_draft_synced',
            delta: result.syncedCount,
          },
        ])
        void flushOfflineUsageBuffer()
        void refreshPack()
      }
    } finally {
      syncingRef.current = false
      setIsSyncing(false)
    }
  }, [userId, loadPending, refreshPack])

  // Initial setup: account-switch purge, SW registration, cached sync timestamp, background refresh
  useEffect(() => {
    let active = true

    async function bootstrap() {
      await Promise.resolve()
      if (!active) return

      setConnectionStatus(
        typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online',
      )

      const standalone = detectIsStandalone()
      setIsStandalone(standalone)
      setInstallPlatform(
        detectInstallPlatform({
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          maxTouchPoints: navigator.maxTouchPoints,
          isStandalone: standalone,
          hasBeforeInstallPrompt: false,
        }),
      )

      if (standalone) {
        recordInstallOnce(
          classifyOs({
            userAgent: navigator.userAgent,
            platform: navigator.platform,
            maxTouchPoints: navigator.maxTouchPoints,
          }),
        )
      }
      if (navigator.onLine) {
        void flushOfflineUsageBuffer()
      }

      try {
        setIsBannerDismissed(window.localStorage.getItem(DISMISS_BANNER_KEY) === '1')
      } catch {
        setIsBannerDismissed(false)
      }

      try {
        const db = getOfflineDb()
        await db.ensureActiveUser(userId)
        const existingPack = await db.getMeetingPack(userId)
        if (active && existingPack?.syncedAt) {
          setLastSyncedAt(existingPack.syncedAt)
        }
        const items = await db.listQueuedMutations(userId)
        if (active) {
          setPendingItems(items)
        }
      } catch {
        // Ignore IDB errors gracefully
      }

      if ('serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
          if (reg.active) {
            reg.active.postMessage({ type: 'WARM_OFFLINE_SHELL' })
          }
        } catch {
          // Non-fatal in dev or unsupported contexts
        }
      }

      if (active) {
        void refreshPack()
        void syncNow()
      }
    }

    void bootstrap()
    return () => {
      active = false
    }
  }, [userId, refreshPack, syncNow])

  // Install prompt capture
  useEffect(() => {
    function handleBeforeInstallPrompt(e: Event) {
      e.preventDefault()
      const promptEvent = e as BeforeInstallPromptEvent
      setDeferredPrompt(promptEvent)
      const standalone = detectIsStandalone()
      setIsStandalone(standalone)
      setInstallPlatform(
        detectInstallPlatform({
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          maxTouchPoints: navigator.maxTouchPoints,
          isStandalone: standalone,
          hasBeforeInstallPrompt: true,
        }),
      )
    }

    function handleAppInstalled() {
      setDeferredPrompt(null)
      setIsStandalone(true)
      setInstallPlatform('standalone')
      recordInstallOnce(
        classifyOs({
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          maxTouchPoints: navigator.maxTouchPoints,
        }),
      )
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  // Online/offline/focus/visibility listeners for auto-sync
  useEffect(() => {
    function handleOnline() {
      setConnectionStatus('online')
      void flushOfflineUsageBuffer()
      void syncNow()
      void refreshPack()
    }
    function handleOffline() {
      setConnectionStatus('offline')
    }
    function handleFocus() {
      if (navigator.onLine) {
        void syncNow()
      }
    }
    function handleVisibility() {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void syncNow()
      }
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [syncNow, refreshPack])

  // Periodic connectivity retry ONLY while queued items exist
  useEffect(() => {
    if (pendingItems.length === 0) return
    const timer = window.setInterval(() => {
      if (navigator.onLine) {
        void syncNow()
      }
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [pendingItems.length, syncNow])

  const triggerInstall = useCallback(async () => {
    if (!deferredPrompt) return false
    try {
      await deferredPrompt.prompt()
      const choice = await deferredPrompt.userChoice
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null)
        setIsStandalone(true)
        setInstallPlatform('standalone')
        recordInstallOnce(
          classifyOs({
            userAgent: navigator.userAgent,
            platform: navigator.platform,
            maxTouchPoints: navigator.maxTouchPoints,
          }),
        )
        void sendUsageEvents([{ scope: 'portal', event_type: 'install_prompt_accepted' }])
        return true
      }
      void sendUsageEvents([{ scope: 'portal', event_type: 'install_prompt_dismissed' }])
      return false
    } catch {
      return false
    }
  }, [deferredPrompt])

  const dismissBanner = useCallback(() => {
    setIsBannerDismissed(true)
    void sendUsageEvents([{ scope: 'portal', event_type: 'install_banner_dismissed' }])
    try {
      window.localStorage.setItem(DISMISS_BANNER_KEY, '1')
    } catch {
      // Ignore storage failures
    }
  }, [])

  const enqueueAudienceNote = useCallback(
    async (params: {
      speechId: string
      speechTitle: string
      speakerName?: string | null
      payload: AudienceNotePayload
    }) => {
      const now = new Date().toISOString()
      const item: QueuedMutation = {
        id: makeQueueId(),
        userId,
        kind: 'audience_note',
        speechId: params.speechId,
        speechTitle: params.speechTitle,
        speakerName: params.speakerName ?? null,
        payload: params.payload,
        status: 'pending',
        attempts: 0,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      }
      await getOfflineDb().enqueueMutation(item)
      bufferOfflineUsageEvents([{ scope: 'portal', event_type: 'offline_draft_queued' }])
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void flushOfflineUsageBuffer()
      }
      await loadPending()
    },
    [userId, loadPending],
  )

  const enqueueEvaluation = useCallback(
    async (params: {
      speechId: string
      speechTitle: string
      speakerName?: string | null
      payload: EvaluationPayload
    }) => {
      const now = new Date().toISOString()
      const item: QueuedMutation = {
        id: makeQueueId(),
        userId,
        kind: 'evaluation',
        speechId: params.speechId,
        speechTitle: params.speechTitle,
        speakerName: params.speakerName ?? null,
        payload: params.payload,
        status: 'pending',
        attempts: 0,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      }
      await getOfflineDb().enqueueMutation(item)
      bufferOfflineUsageEvents([{ scope: 'portal', event_type: 'offline_draft_queued' }])
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void flushOfflineUsageBuffer()
      }
      await loadPending()
    },
    [userId, loadPending],
  )

  const editQueuedItem = useCallback(
    async (id: string, payload: AudienceNotePayload | EvaluationPayload) => {
      await getOfflineDb().updateQueuedMutation(id, userId, (cur) => ({
        ...cur,
        payload,
        status: cur.status === 'failed' ? 'pending' : cur.status,
        lastError: null,
        updatedAt: new Date().toISOString(),
      }))
      await loadPending()
    },
    [userId, loadPending],
  )

  const discardQueuedItem = useCallback(
    async (id: string) => {
      await getOfflineDb().deleteQueuedMutation(id, userId)
      await loadPending()
    },
    [userId, loadPending],
  )

  const clearOfflineDataForLogout = useCallback(async () => {
    try {
      await getOfflineDb().clearAllUserOfflineData()
    } catch {
      // Non-fatal
    }
    setPendingItems([])
    setLastSyncedAt(null)
  }, [])

  const value = useMemo<PwaContextValue>(
    () => ({
      userId,
      isAdmin,
      connectionStatus,
      isOnline: connectionStatus !== 'offline',
      lastSyncedAt,
      pendingItems,
      isSyncing,
      installPlatform,
      isStandalone,
      canPromptInstall: Boolean(deferredPrompt),
      isBannerDismissed,
      triggerInstall,
      dismissBanner,
      openPendingDrawer: () => setDrawerOpen(true),
      closePendingDrawer: () => setDrawerOpen(false),
      refreshPack,
      syncNow,
      enqueueAudienceNote,
      enqueueEvaluation,
      editQueuedItem,
      discardQueuedItem,
      clearOfflineDataForLogout,
    }),
    [
      userId,
      isAdmin,
      connectionStatus,
      lastSyncedAt,
      pendingItems,
      isSyncing,
      installPlatform,
      isStandalone,
      deferredPrompt,
      isBannerDismissed,
      triggerInstall,
      dismissBanner,
      refreshPack,
      syncNow,
      enqueueAudienceNote,
      enqueueEvaluation,
      editQueuedItem,
      discardQueuedItem,
      clearOfflineDataForLogout,
    ],
  )

  return (
    <PwaContext.Provider value={value}>
      <PortalUsageTracker />
      {children}
      <PendingSyncDrawer
        open={drawerOpen}
        items={pendingItems}
        isSyncing={isSyncing}
        isOnline={connectionStatus !== 'offline'}
        lastSyncedAt={lastSyncedAt}
        onClose={() => setDrawerOpen(false)}
        onSyncNow={() => void syncNow()}
        onEditItem={editQueuedItem}
        onDiscardItem={discardQueuedItem}
      />
    </PwaContext.Provider>
  )
}
