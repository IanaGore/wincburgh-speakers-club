// Winchburgh Speakers Club — Progressive Web App Service Worker
// Designed for poor/dropping venue Wi-Fi with fast navigation fallback and strict privacy boundaries.

const SHELL_CACHE = 'wsc-shell-v1'
const STATIC_CACHE = 'wsc-static-v1'
const PINNED_PDF_CACHE = 'wsc-pinned-pdfs-v1'
const NAV_TIMEOUT_MS = 3500

const PRECACHE_URLS = [
  '/offline',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
]

// Paths that must NEVER be cached or intercepted by the Service Worker cache
const NEVER_CACHE_PREFIXES = [
  '/api/speeches/attachments/',
  '/api/guides/',
  '/api/member/',
  '/api/admin/',
  '/auth/',
  '/login',
]

function isNeverCached(url) {
  const path = url.pathname.toLowerCase()
  return NEVER_CACHE_PREFIXES.some((prefix) => path.startsWith(prefix))
}

function isOfflineProtectedNavigation(request, url) {
  if (request.mode !== 'navigate') return false
  if (url.origin !== self.location.origin) return false
  const p = url.pathname
  return (
    p === '/member' ||
    p.startsWith('/member/') ||
    p === '/admin/meetings' ||
    p.startsWith('/admin/meetings/')
  )
}

function extractNextStaticAssets(htmlText) {
  const matches = htmlText.match(/\/_next\/static\/[^"'\s<>)]+/g) || []
  const cleaned = new Set()
  for (const raw of matches) {
    // Strip trailing punctuation if captured inside serialized JSON/JS strings
    const asset = raw.replace(/[\\,;]+$/, '')
    if (asset.startsWith('/_next/static/')) {
      cleaned.add(asset)
    }
  }
  return Array.from(cleaned)
}

async function warmOfflineShell() {
  const shellCache = await caches.open(SHELL_CACHE)
  const staticCache = await caches.open(STATIC_CACHE)

  // Always cache core shell URLs
  await Promise.all(
    PRECACHE_URLS.map(async (url) => {
      try {
        const res = await fetch(url, { cache: 'reload' })
        if (!res.ok) return
        if (url === '/offline') {
          const html = await res.clone().text()
          await shellCache.put(url, res)
          const assets = extractNextStaticAssets(html)
          await Promise.all(
            assets.map(async (assetUrl) => {
              try {
                const existing = await staticCache.match(assetUrl)
                if (existing) return
                const assetRes = await fetch(assetUrl, { cache: 'force-cache' })
                if (assetRes.ok) {
                  await staticCache.put(assetUrl, assetRes)
                }
              } catch {
                // Ignore individual chunk failure so install still completes
              }
            }),
          )
        } else {
          await shellCache.put(url, res)
        }
      } catch {
        // Ignore network failure during background warm
      }
    }),
  )
}

function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  return fetch(request, { signal: controller.signal }).finally(() => {
    clearTimeout(timer)
  })
}

async function serveOfflineFallback() {
  const shellCache = await caches.open(SHELL_CACHE)
  const cached = await shellCache.match('/offline')
  if (cached) {
    return cached
  }
  return new Response(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline — Winchburgh Speakers Club</title></head><body style="font-family:system-ui,sans-serif;background:#0f172a;color:#f8fafc;padding:2rem;text-align:center"><h1>You are offline</h1><p>Please check your connection and try again.</p><button onclick="location.reload()" style="padding:0.75rem 1.25rem;border-radius:999px;border:0;background:#0ea5e9;color:white;font-weight:600">Retry</button></body></html>',
    {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    },
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    warmOfflineShell().then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  const keepCaches = new Set([SHELL_CACHE, STATIC_CACHE, PINNED_PDF_CACHE])
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !keepCaches.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  let url
  try {
    url = new URL(request.url)
  } catch {
    return
  }

  // Strictly bypass private attachments, guides, auth, and live API endpoints
  if (url.origin === self.location.origin && isNeverCached(url)) {
    return
  }

  // 1. Check pinned public role PDFs (supports cross-origin Supabase site-media URLs)
  if (url.pathname.includes('/storage/v1/object/public/site-media/')) {
    event.respondWith(
      (async () => {
        const pdfCache = await caches.open(PINNED_PDF_CACHE)
        const pinned = await pdfCache.match(request.url)
        if (!pinned) {
          // Not pinned — let browser fetch normally
          return fetch(request)
        }
        try {
          const live = await fetchWithTimeout(request, NAV_TIMEOUT_MS)
          if (live.ok) {
            await pdfCache.put(request.url, live.clone())
            return live
          }
          return pinned
        } catch {
          return pinned
        }
      })(),
    )
    return
  }

  // 2. Cache-first for immutable Next.js static bundles
  if (url.origin === self.location.origin && url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      (async () => {
        const staticCache = await caches.open(STATIC_CACHE)
        const cached = await staticCache.match(request)
        if (cached) return cached
        const live = await fetch(request)
        if (live.ok) {
          await staticCache.put(request, live.clone())
        }
        return live
      })(),
    )
    return
  }

  // 3. Fast-timeout network fallback for /member/* and /admin/meetings* navigations
  if (isOfflineProtectedNavigation(request, url)) {
    event.respondWith(
      (async () => {
        try {
          const live = await fetchWithTimeout(request, NAV_TIMEOUT_MS)
          if (live && live.status < 500) {
            return live
          }
          return serveOfflineFallback()
        } catch {
          return serveOfflineFallback()
        }
      })(),
    )
    return
  }

  // 4. Direct /offline navigation — prefer cache when offline, network-with-timeout when online
  if (request.mode === 'navigate' && url.origin === self.location.origin && url.pathname === '/offline') {
    event.respondWith(
      (async () => {
        try {
          const live = await fetchWithTimeout(request, NAV_TIMEOUT_MS)
          if (live.ok) {
            const shellCache = await caches.open(SHELL_CACHE)
            await shellCache.put('/offline', live.clone())
            return live
          }
          return serveOfflineFallback()
        } catch {
          return serveOfflineFallback()
        }
      })(),
    )
  }
})

self.addEventListener('message', (event) => {
  const data = event.data
  if (!data || typeof data !== 'object') return

  if (data.type === 'CLEAR_USER_CACHES') {
    event.waitUntil(caches.delete(PINNED_PDF_CACHE))
    return
  }

  if (data.type === 'WARM_OFFLINE_SHELL') {
    event.waitUntil(warmOfflineShell())
  }
})

// ---------------------------------------------------------------------------
// Future Phase Placeholder: Web Push Notifications
// Keep handler structure here so push can be enabled later without rewriting SW.
//
// self.addEventListener('push', (event) => {
//   // Parse payload and call self.registration.showNotification(...)
// })
//
// self.addEventListener('notificationclick', (event) => {
//   // Focus or open target portal URL
// })
// ---------------------------------------------------------------------------
