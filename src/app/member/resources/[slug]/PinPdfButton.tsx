'use client'

import { useEffect, useState } from 'react'
import { Download, Check, Trash2 } from 'lucide-react'
import {
  isPdfPinned,
  isPinnableRolePdfUrl,
  pinPdfForOffline,
  unpinPdfForOffline,
} from '@/lib/pwa/pinned-pdfs'
import { sendUsageEvents } from '@/lib/usage/client'
import '@/components/pwa/pwa.css'

export default function PinPdfButton({ url, fileName }: { url: string; fileName: string }) {
  const [pinned, setPinned] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const allowed = isPinnableRolePdfUrl(url)

  useEffect(() => {
    if (!allowed) return
    let mounted = true
    void isPdfPinned(url).then((saved) => {
      if (mounted) setPinned(saved)
    })
    return () => {
      mounted = false
    }
  }, [url, allowed])

  if (!allowed) return null

  async function toggle() {
    setError(null)
    setBusy(true)
    try {
      if (pinned) {
        await unpinPdfForOffline(url)
        setPinned(false)
      } else {
        const res = await pinPdfForOffline(url)
        if (!res.ok) {
          setError(res.error ?? 'Could not save offline copy.')
          return
        }
        setPinned(true)
        void sendUsageEvents([{ scope: 'portal', event_type: 'resource_pdf_pin' }])
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
      <button
        type="button"
        className={`pwa-pin-btn${pinned ? ' pwa-pin-btn--saved' : ''}`}
        disabled={busy}
        onClick={() => void toggle()}
        aria-label={
          pinned
            ? `Remove offline copy of ${fileName}`
            : `Save ${fileName} for offline reading`
        }
      >
        {pinned ? (
          <>
            <Check size={14} aria-hidden="true" />
            Saved offline
            <Trash2 size={12} aria-hidden="true" />
          </>
        ) : (
          <>
            <Download size={14} aria-hidden="true" />
            {busy ? 'Saving…' : 'Save for offline'}
          </>
        )}
      </button>
      {error && (
        <span role="alert" style={{ fontSize: '0.78rem', color: '#dc2626' }}>
          {error}
        </span>
      )}
    </span>
  )
}
