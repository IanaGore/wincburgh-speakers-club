'use client'

import { Download, ExternalLink, Share, Smartphone, X } from 'lucide-react'
import { usePwa } from './PwaProvider'

export default function InstallPromptBanner() {
  const pwa = usePwa()
  if (!pwa) return null

  const {
    isStandalone,
    isBannerDismissed,
    installPlatform,
    canPromptInstall,
    triggerInstall,
    dismissBanner,
  } = pwa

  if (isStandalone || isBannerDismissed || installPlatform === 'unsupported') {
    return null
  }

  return (
    <aside className="pwa-install-banner" aria-label="Install phone app">
      <div className="pwa-install-banner__content">
        <h2 className="pwa-install-banner__title">
          <Smartphone size={18} aria-hidden="true" />
          Install Winchburgh on your phone
        </h2>

        {installPlatform === 'android' && (
          <>
            <p className="pwa-install-banner__text">
              Add the club portal to your home screen for one-tap access and offline
              meeting agendas &amp; feedback when venue Wi-Fi drops.
            </p>
            <div className="pwa-install-banner__actions">
              {canPromptInstall ? (
                <button
                  type="button"
                  className="pwa-drawer-btn pwa-drawer-btn--primary"
                  onClick={() => void triggerInstall()}
                >
                  <Download size={15} aria-hidden="true" />
                  Install app
                </button>
              ) : (
                <span className="pwa-install-banner__text">
                  Tap your browser menu (⋮) → <strong>Install app</strong> or{' '}
                  <strong>Add to Home screen</strong>.
                </span>
              )}
            </div>
          </>
        )}

        {installPlatform === 'ios' && (
          <>
            <ol className="pwa-install-steps">
              <li>
                Tap the <strong>Share</strong> button{' '}
                <Share size={13} style={{ verticalAlign: '-2px' }} aria-hidden="true" /> in
                Safari or Chrome.
              </li>
              <li>
                Choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
              </li>
            </ol>
            <p className="pwa-install-banner__text">
              Tip: The first time you open the installed icon, you&apos;ll sign in once and
              stay signed in afterwards.
            </p>
          </>
        )}

        {installPlatform === 'in-app' && (
          <p className="pwa-install-banner__text">
            <ExternalLink size={14} style={{ verticalAlign: '-2px', marginRight: '0.3rem' }} aria-hidden="true" />
            You&apos;re viewing this inside another app&apos;s browser. Tap the menu and
            choose <strong>Open in Safari</strong> (iPhone) or <strong>Open in Chrome</strong>{' '}
            (Android) to install it on your home screen.
          </p>
        )}
      </div>

      <button
        type="button"
        className="pwa-install-banner__dismiss"
        onClick={dismissBanner}
        aria-label="Dismiss install banner"
      >
        <X size={18} aria-hidden="true" />
      </button>
    </aside>
  )
}
