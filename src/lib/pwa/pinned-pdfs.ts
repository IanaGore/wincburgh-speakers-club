export const PINNED_PDF_CACHE = 'wsc-pinned-pdfs-v1'

const PUBLIC_SITE_MEDIA_PATH = '/storage/v1/object/public/site-media/'
const FORBIDDEN_PATHS = [
  '/api/speeches/attachments/',
  '/api/guides/',
  '/api/member/',
  '/api/admin/',
]

/**
 * Strictly allowlist only public Supabase `site-media` role resource URLs.
 * Private speech attachments, video guides, and non-HTTP(S) URLs are rejected.
 */
export function isPinnableRolePdfUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false
  const trimmed = rawUrl.trim()
  if (!trimmed) return false

  let parsed: URL
  try {
    parsed = new URL(trimmed, 'https://placeholder.local')
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return false
  }

  const lowerPath = parsed.pathname.toLowerCase()
  for (const forbidden of FORBIDDEN_PATHS) {
    if (lowerPath.startsWith(forbidden) || lowerPath.includes(forbidden)) {
      return false
    }
  }

  // Only allow public Supabase site-media object URLs
  if (!parsed.pathname.includes(PUBLIC_SITE_MEDIA_PATH)) {
    return false
  }

  // For remote URLs, require https (allow http only for local dev/test origins)
  if (
    parsed.protocol === 'http:' &&
    parsed.hostname !== 'localhost' &&
    parsed.hostname !== '127.0.0.1'
  ) {
    return false
  }

  return true
}

function getCacheStorage(): CacheStorage | null {
  if (typeof window === 'undefined' || !('caches' in window)) return null
  return window.caches
}

export async function isPdfPinned(url: string): Promise<boolean> {
  if (!isPinnableRolePdfUrl(url)) return false
  const storage = getCacheStorage()
  if (!storage) return false
  try {
    const cache = await storage.open(PINNED_PDF_CACHE)
    const match = await cache.match(url)
    return Boolean(match)
  } catch {
    return false
  }
}

export async function listPinnedPdfUrls(): Promise<string[]> {
  const storage = getCacheStorage()
  if (!storage) return []
  try {
    const cache = await storage.open(PINNED_PDF_CACHE)
    const keys = await cache.keys()
    return keys.map((req) => req.url)
  } catch {
    return []
  }
}

export async function pinPdfForOffline(url: string): Promise<{ ok: boolean; error?: string }> {
  if (!isPinnableRolePdfUrl(url)) {
    return { ok: false, error: 'Only public role resource files can be saved for offline viewing.' }
  }
  const storage = getCacheStorage()
  if (!storage) {
    return { ok: false, error: 'Offline file storage is not supported in this browser.' }
  }

  try {
    const response = await fetch(url, { mode: 'cors', credentials: 'omit' })
    if (!response.ok) {
      return { ok: false, error: 'Could not download file right now. Please try again.' }
    }
    const cache = await storage.open(PINNED_PDF_CACHE)
    await cache.put(url, response.clone())
    return { ok: true }
  } catch {
    return { ok: false, error: 'Network error while saving file for offline use.' }
  }
}

export async function unpinPdfForOffline(url: string): Promise<boolean> {
  const storage = getCacheStorage()
  if (!storage) return false
  try {
    const cache = await storage.open(PINNED_PDF_CACHE)
    return await cache.delete(url)
  } catch {
    return false
  }
}

export async function clearPinnedPdfs(): Promise<void> {
  const storage = getCacheStorage()
  if (!storage) return
  try {
    await storage.delete(PINNED_PDF_CACHE)
  } catch {
    // Non-fatal
  }
}
