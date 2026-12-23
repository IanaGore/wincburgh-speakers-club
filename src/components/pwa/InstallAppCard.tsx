'use client'

import { CheckCircle2, Download, ExternalLink, Share, Smartphone } from 'lucide-react'
import { usePwa } from './PwaProvider'

export default function InstallAppCard() {
  const pwa = usePwa()
  if (!pwa) return null

  const { isStandalone, installPlatform, canPromptInstall, triggerInstall } = pwa

  return (
    <section className="pwa-install-card" aria-labelledby="install-app-heading">
      <h2 id="install-app-heading" className="pwa-install-card__title">
        <Smartphone size={20} aria-hidden="true" />
        Install Phone App
      </h2>

      {isStandalone ? (
        <p className="pwa-install-card__text" style={{ color: '#86efac', marginBottom: 0 }}>
          <CheckCircle2
            size={16}
            style={{ verticalAlign: '-3px', marginRight: '0.4rem' }}
            aria-hidden="true"
          />
          Installed on this device. Upcoming agendas, role guides, and offline feedback
          drafting are ready to use at meetings.
        </p>
      ) : installPlatform === 'android' ? (
        <>
          <p className="pwa-install-card__text">
            Add Winchburgh Speakers Club to your home screen for one-tap access and offline
            support at club meetings.
          </p>
          {canPromptInstall ? (
            <button
              type="button"
              className="btn-primary"
              onClick={() => void triggerInstall()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
            >
              <Download size={16} aria-hidden="true" />
              Install Phone App
            </button>
          ) : (
            <p className="pwa-install-card__text" style={{ marginBottom: 0 }}>
              Open your browser menu (⋮) and choose <strong>Install app</strong> or{' '}
              <strong>Add to Home screen</strong>.
            </p>
          )}
        </>
      ) : installPlatform === 'ios' ? (
        <>
          <p className="pwa-install-card__text">
            Install the club portal on your iPhone or iPad in two steps:
          </p>
          <ol className="pwa-install-steps" style={{ marginBottom: '0.75rem' }}>
            <li>
              Tap the <strong>Share</strong> button{' '}
              <Share size={13} style={{ verticalAlign: '-2px' }} aria-hidden="true" /> in
              Safari or Chrome.
            </li>
            <li>
              Scroll down and tap <strong>Add to Home Screen</strong>, then{' '}
              <strong>Add</strong>.
            </li>
          </ol>
          <p className="pwa-install-card__text" style={{ marginBottom: 0, fontSize: '0.84rem' }}>
            Note: The first time you launch from your home screen icon, sign in once — you
            will stay signed in afterwards.
          </p>
        </>
      ) : installPlatform === 'in-app' ? (
        <p className="pwa-install-card__text" style={{ marginBottom: 0 }}>
          <ExternalLink
            size={14}
            style={{ verticalAlign: '-2px', marginRight: '0.35rem' }}
            aria-hidden="true"
          />
          This link opened inside an in-app browser (such as WhatsApp or Gmail). Choose{' '}
          <strong>Open in Safari</strong> (iPhone) or <strong>Open in Chrome</strong>{' '}
          (Android) to install the app.
        </p>
      ) : (
        <p className="pwa-install-card__text" style={{ marginBottom: 0 }}>
          Open the member portal on your phone in <strong>Safari</strong> (iPhone) or{' '}
          <strong>Chrome</strong> (Android) to add it to your home screen for offline meeting
          access.
        </p>
      )}
    </section>
  )
}
