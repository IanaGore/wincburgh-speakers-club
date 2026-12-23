import { describe, expect, it } from 'vitest'
import { detectInstallPlatform } from './platform'

describe('detectInstallPlatform', () => {
  it('returns standalone when already installed', () => {
    expect(
      detectInstallPlatform({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
        isStandalone: true,
        hasBeforeInstallPrompt: false,
      }),
    ).toBe('standalone')
  })

  it('detects WhatsApp and Gmail in-app browsers', () => {
    expect(
      detectInstallPlatform({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) WhatsApp/2.24.0',
        isStandalone: false,
        hasBeforeInstallPrompt: false,
      }),
    ).toBe('in-app')
    expect(
      detectInstallPlatform({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) GSA/300.0 Mobile',
        isStandalone: false,
        hasBeforeInstallPrompt: false,
      }),
    ).toBe('in-app')
  })

  it('detects iOS Safari and iPadOS desktop UA', () => {
    expect(
      detectInstallPlatform({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
        isStandalone: false,
        hasBeforeInstallPrompt: false,
      }),
    ).toBe('ios')
    expect(
      detectInstallPlatform({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        platform: 'MacIntel',
        maxTouchPoints: 5,
        isStandalone: false,
        hasBeforeInstallPrompt: false,
      }),
    ).toBe('ios')
  })

  it('detects Android Chrome / beforeinstallprompt', () => {
    expect(
      detectInstallPlatform({
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130.0 Mobile Safari/537.36',
        isStandalone: false,
        hasBeforeInstallPrompt: true,
      }),
    ).toBe('android')
  })

  it('returns unsupported for desktop without install prompt', () => {
    expect(
      detectInstallPlatform({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 0,
        isStandalone: false,
        hasBeforeInstallPrompt: false,
      }),
    ).toBe('unsupported')
  })
})
