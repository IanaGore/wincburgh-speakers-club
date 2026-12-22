'use client'

import Link from 'next/link'
import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'wsc_hide_guide_welcome_v1'
const EVENT_NAME = 'wsc-guide-welcome-change'

function subscribe(callback: () => void) {
  window.addEventListener('storage', callback)
  window.addEventListener(EVENT_NAME, callback)
  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener(EVENT_NAME, callback)
  }
}

function getClientSnapshot(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function getServerSnapshot(): boolean {
  return true
}

export default function GuideWelcomeCard() {
  const isDismissed = useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot,
  )

  if (isDismissed) return null

  function handleDismiss() {
    try {
      window.localStorage.setItem(STORAGE_KEY, '1')
    } catch {
      // Ignore storage quota / private-browsing errors
    }
    window.dispatchEvent(new Event(EVENT_NAME))
  }

  return (
    <aside className="dash-guide-card" aria-label="Member portal video guide">
      <div className="dash-guide-card__body">
        <span className="dash-guide-card__eyebrow">Video Guide</span>
        <p className="dash-guide-card__text">
          New to the portal? Watch our bite-sized video guide to learn how to volunteer, log
          speeches, and share feedback at your own pace.
        </p>
      </div>
      <div className="dash-guide-card__actions">
        <Link href="/member/resources/guide" className="dash-guide-card__cta">
          Watch Video Guide →
        </Link>
        <button
          type="button"
          className="dash-guide-card__dismiss"
          onClick={handleDismiss}
          aria-label="Dismiss video guide welcome card"
        >
          Dismiss
        </button>
      </div>
    </aside>
  )
}
