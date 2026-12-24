import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bufferOfflineUsageEvents,
  flushOfflineUsageBuffer,
  INSTALL_RECORDED_KEY,
  OFFLINE_BUFFER_KEY,
  PORTAL_VISIT_KEY,
  recordInstallOnce,
  recordPortalVisitOncePerSession,
  recordPublicVisitOncePerSession,
} from '../client'

class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  clear() {
    this.map.clear()
  }
  getItem(key: string) {
    return this.map.get(key) ?? null
  }
  key(index: number) {
    return Array.from(this.map.keys())[index] ?? null
  }
  removeItem(key: string) {
    this.map.delete(key)
  }
  setItem(key: string, value: string) {
    this.map.set(key, value)
  }
}

describe('usage client deduplication and offline buffer', () => {
  let localStorageMock: MemoryStorage
  let sessionStorageMock: MemoryStorage

  beforeEach(() => {
    localStorageMock = new MemoryStorage()
    sessionStorageMock = new MemoryStorage()
    vi.stubGlobal('window', {
      localStorage: localStorageMock,
      sessionStorage: sessionStorageMock,
      location: { host: 'localhost:3000' },
    })
    vi.stubGlobal('navigator', { onLine: true, userAgent: 'Mozilla/5.0' })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('records app_installed once per device across repeat calls', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))

    expect(recordInstallOnce('ios', fetchMock)).toBe(true)
    expect(recordInstallOnce('ios', fetchMock)).toBe(false)
    expect(localStorageMock.getItem(INSTALL_RECORDED_KEY)).toBe('1')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string)
    expect(body.events).toEqual([
      { scope: 'portal', event_type: 'app_installed' },
      { scope: 'portal', event_type: 'app_installed', dimension_key: 'os', dimension_value: 'ios' },
    ])
  })

  it('deduplicates portal and public visits per browser session', () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))

    expect(recordPortalVisitOncePerSession('installed_app', 'ios', fetchMock)).toBe(true)
    expect(recordPortalVisitOncePerSession('installed_app', 'ios', fetchMock)).toBe(false)
    expect(sessionStorageMock.getItem(PORTAL_VISIT_KEY)).toBe('1')

    expect(recordPublicVisitOncePerSession('mobile_web', 'android', 'search', fetchMock)).toBe(true)
    expect(recordPublicVisitOncePerSession('mobile_web', 'android', 'search', fetchMock)).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('buffers, coalesces, retains on failure, and clears offline counts on flush', async () => {
    bufferOfflineUsageEvents([
      { scope: 'portal', event_type: 'offline_shell_open' },
      { scope: 'portal', event_type: 'offline_draft_queued' },
      { scope: 'portal', event_type: 'offline_draft_queued' },
    ])

    const buffered = JSON.parse(localStorageMock.getItem(OFFLINE_BUFFER_KEY)!)
    expect(buffered).toEqual([
      { scope: 'portal', event_type: 'offline_shell_open', dimension_key: '', dimension_value: '', delta: 1 },
      { scope: 'portal', event_type: 'offline_draft_queued', dimension_key: '', dimension_value: '', delta: 2 },
    ])

    const failFetch = vi.fn().mockResolvedValue(new Response(null, { status: 500 }))
    expect(await flushOfflineUsageBuffer(failFetch)).toBe(false)
    expect(localStorageMock.getItem(OFFLINE_BUFFER_KEY)).not.toBeNull()

    const okFetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    expect(await flushOfflineUsageBuffer(okFetch)).toBe(true)
    expect(localStorageMock.getItem(OFFLINE_BUFFER_KEY)).toBeNull()
  })

  it('does not flush while navigator.onLine is false', async () => {
    vi.stubGlobal('navigator', { onLine: false, userAgent: 'Mozilla/5.0' })
    bufferOfflineUsageEvents([{ scope: 'portal', event_type: 'offline_shell_open' }])

    const fetchMock = vi.fn()
    expect(await flushOfflineUsageBuffer(fetchMock)).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(localStorageMock.getItem(OFFLINE_BUFFER_KEY)).not.toBeNull()
  })
})
