import { IN_APP_BROWSER_PATTERN } from '@/lib/pwa/platform'
import type { UsageOs, UsageReferrer, UsageSurface } from './schema'

export interface ClientEnvInput {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
  isStandalone: boolean
}

export function classifyOs(input: {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
}): UsageOs {
  const ua = input.userAgent || ''
  const isIosDevice = /iPhone|iPad|iPod/i.test(ua)
  const isIpadOsDesktopUa =
    input.platform === 'MacIntel' && (input.maxTouchPoints ?? 0) > 1
  if (isIosDevice || isIpadOsDesktopUa) {
    return 'ios'
  }
  if (/Android/i.test(ua)) {
    return 'android'
  }
  if (/Windows NT|Macintosh|Mac OS X|Linux|CrOS/i.test(ua) && !/Mobile/i.test(ua)) {
    return 'desktop'
  }
  return 'other'
}

export function classifySurface(input: ClientEnvInput): UsageSurface {
  if (input.isStandalone) {
    return 'installed_app'
  }
  const ua = input.userAgent || ''
  if (IN_APP_BROWSER_PATTERN.test(ua)) {
    return 'in_app_browser'
  }
  const os = classifyOs(input)
  if (os === 'ios' || os === 'android' || /Mobile|Tablet|iPad/i.test(ua)) {
    return 'mobile_web'
  }
  return 'desktop_web'
}

const SEARCH_HOST_PATTERN =
  /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com|yahoo\.com|ecosia\.org|brave\.com|startpage\.com|baidu\.com|yandex\.[a-z.]+|kagi\.com|qwant\.com)$/i

const SOCIAL_HOST_PATTERN =
  /(^|\.)(facebook\.com|fb\.com|m\.facebook\.com|l\.facebook\.com|instagram\.com|t\.co|twitter\.com|x\.com|linkedin\.com|lnkd\.in|whatsapp\.com|wa\.me|reddit\.com|tiktok\.com|youtube\.com|youtu\.be|pinterest\.[a-z.]+|threads\.net|bsky\.app|mastodon\.social|nextdoor\.co\.uk|nextdoor\.com)$/i

/**
 * Classifies a referrer into a coarse privacy-safe bucket using only its hostname.
 * Full URLs, paths, and query parameters are immediately discarded.
 */
export function classifyReferrer(referrer: string, ownHost?: string): UsageReferrer {
  const trimmed = (referrer || '').trim()
  if (!trimmed) return 'direct'

  let hostname: string
  try {
    const parsed = new URL(trimmed)
    hostname = parsed.hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return 'direct'
  }

  if (!hostname) return 'direct'

  if (ownHost) {
    const cleanOwn = ownHost.split(':')[0].toLowerCase().replace(/^www\./, '')
    if (cleanOwn && hostname === cleanOwn) {
      return 'direct'
    }
  }

  if (SEARCH_HOST_PATTERN.test(hostname)) {
    return 'search'
  }
  if (SOCIAL_HOST_PATTERN.test(hostname)) {
    return 'social'
  }
  return 'other'
}

// Excludes known crawlers, link-previewers, headless browsers, and CLI clients.
// Deliberately does NOT match human in-app browsers (WhatsApp/, FBAN, FBAV, FB_IAB, Instagram, GSA/, LinkedInApp).
const BOT_USER_AGENT_PATTERN =
  /googlebot|bingbot|slurp|duckduckbot|baiduspider|yandexbot|applebot|ahrefsbot|semrushbot|mj12bot|dotbot|bytespider|facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|whatsapp\/\d+\.\d+.*preview|gptbot|claudebot|anthropic-ai|perplexitybot|ccbot|headlesschrome|lighthouse|playwright|puppeteer|phantomjs|pingdom|uptimerobot|statuscake|curl\/|wget\/|python-requests|python-urllib|go-http-client|java\/|okhttp|axios\/|node-fetch|undici|\bbot\b|crawler|spider/i

export interface RequestFilterHeaders {
  userAgent?: string | null
  purpose?: string | null
  secPurpose?: string | null
  nextRouterPrefetch?: string | null
}

export function isBotOrPrefetchRequest(headers: RequestFilterHeaders): boolean {
  const purpose = (headers.purpose ?? '').toLowerCase()
  const secPurpose = (headers.secPurpose ?? '').toLowerCase()
  if (
    purpose.includes('prefetch') ||
    secPurpose.includes('prefetch') ||
    headers.nextRouterPrefetch === '1'
  ) {
    return true
  }

  const ua = headers.userAgent ?? ''
  if (!ua.trim()) {
    return true
  }

  return BOT_USER_AGENT_PATTERN.test(ua)
}

export function isSameOriginRequest(params: {
  origin: string | null
  host: string | null
  secFetchSite: string | null
}): boolean {
  const fetchSite = (params.secFetchSite ?? '').toLowerCase()
  if (fetchSite === 'cross-site') {
    return false
  }

  if (params.origin) {
    if (!params.host) return false
    try {
      const originHost = new URL(params.origin).host.toLowerCase()
      return originHost === params.host.toLowerCase()
    } catch {
      return false
    }
  }

  return true
}
