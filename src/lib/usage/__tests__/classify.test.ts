import { describe, expect, it } from 'vitest'
import {
  classifyOs,
  classifyReferrer,
  classifySurface,
  isBotOrPrefetchRequest,
  isSameOriginRequest,
} from '../classify'

describe('classifyOs & classifySurface', () => {
  it('classifies standalone PWA launches as installed_app', () => {
    expect(
      classifySurface({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
        isStandalone: true,
      }),
    ).toBe('installed_app')
    expect(
      classifySurface({
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130.0 Mobile',
        isStandalone: true,
      }),
    ).toBe('installed_app')
  })

  it('distinguishes iOS Safari, iPadOS desktop UA, Android, desktop, and in-app browsers', () => {
    expect(
      classifyOs({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      }),
    ).toBe('ios')
    expect(
      classifyOs({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      }),
    ).toBe('ios')
    expect(
      classifySurface({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        platform: 'MacIntel',
        maxTouchPoints: 5,
        isStandalone: false,
      }),
    ).toBe('mobile_web')
    expect(
      classifyOs({
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36',
      }),
    ).toBe('android')
    expect(
      classifySurface({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) WhatsApp/2.24.0',
        isStandalone: false,
      }),
    ).toBe('in_app_browser')
    expect(
      classifySurface({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0',
        isStandalone: false,
      }),
    ).toBe('desktop_web')
    expect(
      classifyOs({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0',
      }),
    ).toBe('desktop')
  })
})

describe('classifyReferrer', () => {
  it('buckets referrers without retaining URL paths', () => {
    expect(classifyReferrer('')).toBe('direct')
    expect(classifyReferrer('not-a-url')).toBe('direct')
    expect(
      classifyReferrer('https://www.winchburghspeakers.org/meetings?ref=1', 'winchburghspeakers.org'),
    ).toBe('direct')
    expect(classifyReferrer('https://www.google.co.uk/search?q=speakers+club')).toBe('search')
    expect(classifyReferrer('https://duckduckgo.com/?q=winchburgh')).toBe('search')
    expect(classifyReferrer('https://m.facebook.com/story.php?id=123')).toBe('social')
    expect(classifyReferrer('https://www.linkedin.com/feed/')).toBe('social')
    expect(classifyReferrer('https://l.instagram.com/?u=https://example.com')).toBe('social')
    expect(classifyReferrer('https://westlothian.gov.uk/community')).toBe('other')
  })
})

describe('isBotOrPrefetchRequest', () => {
  it('filters crawlers, CLI tools, empty UAs, and prefetch requests', () => {
    expect(isBotOrPrefetchRequest({ userAgent: 'Googlebot/2.1 (+http://www.google.com/bot.html)' })).toBe(true)
    expect(isBotOrPrefetchRequest({ userAgent: 'facebookexternalhit/1.1' })).toBe(true)
    expect(isBotOrPrefetchRequest({ userAgent: 'curl/8.7.1' })).toBe(true)
    expect(isBotOrPrefetchRequest({ userAgent: '' })).toBe(true)
    expect(
      isBotOrPrefetchRequest({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
        purpose: 'prefetch',
      }),
    ).toBe(true)
    expect(
      isBotOrPrefetchRequest({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
        nextRouterPrefetch: '1',
      }),
    ).toBe(true)
  })

  it('does NOT block human browsers or human in-app browsers', () => {
    expect(
      isBotOrPrefetchRequest({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) WhatsApp/2.24.0',
      }),
    ).toBe(false)
    expect(
      isBotOrPrefetchRequest({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) [FBAN/FBIOS;FBAV/450.0]',
      }),
    ).toBe(false)
    expect(
      isBotOrPrefetchRequest({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) GSA/300.0 Mobile',
      }),
    ).toBe(false)
    expect(
      isBotOrPrefetchRequest({
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130.0 Mobile Safari/537.36',
      }),
    ).toBe(false)
  })
})

describe('isSameOriginRequest', () => {
  it('allows matching origin and blocks cross-site origins', () => {
    expect(
      isSameOriginRequest({
        origin: 'https://winchburgh.example',
        host: 'winchburgh.example',
        secFetchSite: 'same-origin',
      }),
    ).toBe(true)
    expect(
      isSameOriginRequest({
        origin: 'https://evil.example',
        host: 'winchburgh.example',
        secFetchSite: 'cross-site',
      }),
    ).toBe(false)
    expect(
      isSameOriginRequest({
        origin: 'https://evil.example',
        host: 'winchburgh.example',
        secFetchSite: null,
      }),
    ).toBe(false)
  })
})
