import type { PlatformInstallMode } from './types'

export interface PlatformDetectInput {
  userAgent: string
  maxTouchPoints?: number
  platform?: string
  isStandalone: boolean
  hasBeforeInstallPrompt: boolean
}

export const IN_APP_BROWSER_PATTERN =
  /WhatsApp|FBAN|FBAV|FB_IAB|Instagram|Line\/|GSA\/|LinkedInApp|MicroMessenger|wv\)|Twitter|Snapchat/i

export function detectIsStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const standaloneMedia =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches
  const iosStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone,
  )
  return standaloneMedia || iosStandalone
}

export function detectInstallPlatform(input: PlatformDetectInput): PlatformInstallMode {
  if (input.isStandalone) return 'standalone'

  const ua = input.userAgent || ''

  // Detect common social/email in-app WebViews before iOS/Android
  if (IN_APP_BROWSER_PATTERN.test(ua)) {
    return 'in-app'
  }

  // Detect iOS / iPadOS (including iPadOS 13+ desktop Safari UA)
  const isIosDevice = /iPhone|iPad|iPod/i.test(ua)
  const isIpadOsDesktopUa =
    input.platform === 'MacIntel' && (input.maxTouchPoints ?? 0) > 1
  if (isIosDevice || isIpadOsDesktopUa) {
    return 'ios'
  }

  // Android or any browser that fired beforeinstallprompt
  if (input.hasBeforeInstallPrompt || /Android/i.test(ua)) {
    return 'android'
  }

  return 'unsupported'
}
