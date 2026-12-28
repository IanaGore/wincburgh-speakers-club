'use client'

import { useState, useTransition } from 'react'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { declineMember } from './actions'

export default function DeclineRegistrationButton({
  memberId,
  memberName,
}: {
  memberId: string
  memberName: string
}) {
  const [open, setOpen] = useState(false)
  const [sendEmail, setSendEmail] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleOpen() {
    setSendEmail(false)
    setError(null)
    setOpen(true)
  }

  function handleConfirm() {
    const shouldNotify = sendEmail
    setOpen(false)
    setError(null)
    startTransition(async () => {
      try {
        await declineMember(memberId, shouldNotify)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not decline registration.')
      }
    })
  }

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
        <button
          type="button"
          className="wsc-btn wsc-btn-sm wsc-btn-ghost"
          onClick={handleOpen}
          disabled={isPending}
          style={{ color: 'oklch(0.45 0.16 25)', borderColor: 'oklch(0.82 0.08 25)' }}
        >
          {isPending ? 'Declining…' : 'Decline'}
        </button>
        {error && (
          <span role="alert" style={{ fontSize: 12, color: 'oklch(0.50 0.18 25)' }}>
            {error}
          </span>
        )}
      </div>

      <ConfirmDialog
        open={open}
        title="Decline registration"
        message={`Remove the pending registration for ${memberName}? This will delete their unapproved account.`}
        confirmLabel="Decline registration"
        cancelLabel="Cancel"
        destructive
        onConfirm={handleConfirm}
        onClose={() => setOpen(false)}
      >
        <label
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            fontSize: 14,
            color: 'var(--ink-2)',
            marginBottom: 20,
            cursor: 'pointer',
            lineHeight: 1.45,
          }}
        >
          <input
            type="checkbox"
            checked={sendEmail}
            onChange={e => setSendEmail(e.target.checked)}
            style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--clay)' }}
          />
          <span>Send a polite email explaining portal accounts are for club members</span>
        </label>
      </ConfirmDialog>
    </>
  )
}
