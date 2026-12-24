import { detectIsStandalone } from '@/lib/pwa/platform'
import { classifyOs, classifyReferrer, classifySurface } from './classify'
import {
  MAX_EVENT_DELTA,
  type ClientUsageEventInput,
  type UsageOs,
  type UsageReferrer,
  type UsageSurface,
} from './schema'

export const USAGE_ENDPOINT = '/api/usage/event'
export const INSTALL_RECORDED_KEY = 'wsc_pwa_install_recorded'
export const PORTAL_VISIT_KEY = 'wsc_portal_visit_recorded'
export const PUBLIC_VISIT_KEY = 'wsc_public_visit_recorded'
export const OFFLINE_BUFFER_KEY = 'wsc_usage_offline_buffer'
const MAX_BUFFER_KEYS = 30
const MAX_EVENTS_PER_REQUEST = 25

interface BufferedEvent {
  scope: ClientUsageEventInput['scope']
  event_type: ClientUsageEventInput['event_type']
  dimension_key: string
  dimension_value: string
  delta: number
}

function safeGetStorage(kind: 'local' | 'session'): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage
  } catch {
    return null
  }
}

export function getClientEnvironment(): {
  surface: UsageSurface
  os: UsageOs
  referrer: UsageReferrer
} {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { surface: 'desktop_web', os: 'other', referrer: 'direct' }
  }
  const isStandalone = detectIsStandalone()
  const input = {
    userAgent: navigator.userAgent ?? '',
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    isStandalone,
  }
  return {
    surface: classifySurface(input),
    os: classifyOs(input),
    referrer: classifyReferrer(document.referrer ?? '', window.location.host),
  }
}

export async function sendUsageEvents(
  events: ClientUsageEventInput[],
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  if (events.length === 0) return true
  if (typeof window === 'undefined') return false

  try {
    let allOk = true
    for (let i = 0; i < events.length; i += MAX_EVENTS_PER_REQUEST) {
      const chunk = events.slice(i, i + MAX_EVENTS_PER_REQUEST)
      const res = await fetchFn(USAGE_ENDPOINT, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: chunk }),
        keepalive: true,
      })
      if (!res.ok) {
        allOk = false
      }
    }
    return allOk
  } catch {
    return false
  }
}

function makeBufferKey(event: BufferedEvent): string {
  return `${event.scope}|${event.event_type}|${event.dimension_key}|${event.dimension_value}`
}

function readBuffer(): BufferedEvent[] {
  const storage = safeGetStorage('local')
  if (!storage) return []
  try {
    const raw = storage.getItem(OFFLINE_BUFFER_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is BufferedEvent =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.scope === 'string' &&
        typeof item.event_type === 'string' &&
        typeof item.dimension_key === 'string' &&
        typeof item.dimension_value === 'string' &&
        typeof item.delta === 'number' &&
        Number.isInteger(item.delta) &&
        item.delta > 0,
    )
  } catch {
    return []
  }
}

function writeBuffer(items: BufferedEvent[]): void {
  const storage = safeGetStorage('local')
  if (!storage) return
  try {
    if (items.length === 0) {
      storage.removeItem(OFFLINE_BUFFER_KEY)
    } else {
      storage.setItem(OFFLINE_BUFFER_KEY, JSON.stringify(items))
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function bufferOfflineUsageEvents(events: ClientUsageEventInput[]): void {
  if (events.length === 0) return
  const current = readBuffer()
  const byKey = new Map<string, BufferedEvent>()
  for (const item of current) {
    byKey.set(makeBufferKey(item), item)
  }

  for (const ev of events) {
    const normalized: BufferedEvent = {
      scope: ev.scope,
      event_type: ev.event_type,
      dimension_key: ev.dimension_key ?? '',
      dimension_value: ev.dimension_value ?? '',
      delta: Math.min(MAX_EVENT_DELTA, Math.max(1, Math.trunc(ev.delta ?? 1))),
    }
    const key = makeBufferKey(normalized)
    const existing = byKey.get(key)
    if (existing) {
      existing.delta = Math.min(MAX_EVENT_DELTA, existing.delta + normalized.delta)
    } else if (byKey.size < MAX_BUFFER_KEYS) {
      byKey.set(key, normalized)
    }
  }

  writeBuffer(Array.from(byKey.values()))
}

export async function flushOfflineUsageBuffer(
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false
  }
  const items = readBuffer()
  if (items.length === 0) return true

  const ok = await sendUsageEvents(items, fetchFn)
  if (ok) {
    // Re-read in case new items were buffered while the request was in flight
    const latest = readBuffer()
    const sentSnapshot = new Map<string, number>()
    for (const sent of items) {
      sentSnapshot.set(makeBufferKey(sent), sent.delta)
    }
    const remaining: BufferedEvent[] = []
    for (const item of latest) {
      const sentDelta = sentSnapshot.get(makeBufferKey(item)) ?? 0
      const diff = item.delta - sentDelta
      if (diff > 0) {
        remaining.push({ ...item, delta: diff })
      }
    }
    writeBuffer(remaining)
  }
  return ok
}

export function trackPortalEvent(
  event: ClientUsageEventInput,
  options?: { bufferIfOffline?: boolean },
  fetchFn: typeof fetch = fetch,
): void {
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine
  if (isOffline) {
    if (options?.bufferIfOffline) {
      bufferOfflineUsageEvents([event])
    }
    return
  }

  void sendUsageEvents([event], fetchFn).then((ok) => {
    if (!ok && options?.bufferIfOffline) {
      bufferOfflineUsageEvents([event])
    }
  })
}

export function recordInstallOnce(
  os: UsageOs,
  fetchFn: typeof fetch = fetch,
): boolean {
  const storage = safeGetStorage('local')
  if (!storage) return false
  try {
    if (storage.getItem(INSTALL_RECORDED_KEY) === '1') {
      return false
    }
    storage.setItem(INSTALL_RECORDED_KEY, '1')
  } catch {
    return false
  }

  const events: ClientUsageEventInput[] = [
    { scope: 'portal', event_type: 'app_installed' },
    { scope: 'portal', event_type: 'app_installed', dimension_key: 'os', dimension_value: os },
  ]
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    bufferOfflineUsageEvents(events)
  } else {
    void sendUsageEvents(events, fetchFn).then((ok) => {
      if (!ok) bufferOfflineUsageEvents(events)
    })
  }
  return true
}

export function recordPortalVisitOncePerSession(
  surface: UsageSurface,
  os: UsageOs,
  fetchFn: typeof fetch = fetch,
): boolean {
  const storage = safeGetStorage('session')
  if (storage) {
    try {
      if (storage.getItem(PORTAL_VISIT_KEY) === '1') {
        return false
      }
      storage.setItem(PORTAL_VISIT_KEY, '1')
    } catch {
      return false
    }
  } else {
    return false
  }

  void sendUsageEvents(
    [
      { scope: 'portal', event_type: 'portal_visit' },
      { scope: 'portal', event_type: 'portal_visit', dimension_key: 'surface', dimension_value: surface },
      { scope: 'portal', event_type: 'portal_visit', dimension_key: 'os', dimension_value: os },
    ],
    fetchFn,
  )
  return true
}

export function recordPublicVisitOncePerSession(
  surface: UsageSurface,
  os: UsageOs,
  referrer: UsageReferrer,
  fetchFn: typeof fetch = fetch,
): boolean {
  const storage = safeGetStorage('session')
  if (storage) {
    try {
      if (storage.getItem(PUBLIC_VISIT_KEY) === '1') {
        return false
      }
      storage.setItem(PUBLIC_VISIT_KEY, '1')
    } catch {
      return false
    }
  } else {
    return false
  }

  void sendUsageEvents(
    [
      { scope: 'public', event_type: 'public_visit' },
      { scope: 'public', event_type: 'public_visit', dimension_key: 'surface', dimension_value: surface },
      { scope: 'public', event_type: 'public_visit', dimension_key: 'os', dimension_value: os },
      { scope: 'public', event_type: 'public_visit', dimension_key: 'referrer', dimension_value: referrer },
    ],
    fetchFn,
  )
  return true
}
