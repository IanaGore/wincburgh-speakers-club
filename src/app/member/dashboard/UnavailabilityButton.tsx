'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toggleMeetingUnavailability } from './actions'

export default function UnavailabilityButton({
  meetingId,
  initialUnavailable,
  dark = false,
}: {
  meetingId: string
  initialUnavailable: boolean
  dark?: boolean
}) {
  const router = useRouter()
  const [unavailable, setUnavailable] = useState(initialUnavailable)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleToggle() {
    setError(null)
    startTransition(async () => {
      const fd = new FormData()
      fd.set('meetingId', meetingId)
      const res = await toggleMeetingUnavailability(fd)
      if (res?.error) {
        setError(res.error)
        return
      }
      setUnavailable(Boolean(res?.unavailable))
      router.refresh()
    })
  }

  return (
    <div className="dash-away-wrap">
      <button
        type="button"
        onClick={handleToggle}
        disabled={isPending}
        aria-pressed={unavailable}
        className={`dash-away-btn${dark ? ' dash-away-btn--dark' : ''}${
          unavailable ? ' dash-away-btn--active' : ''
        }`}
      >
        {isPending
          ? 'Saving…'
          : unavailable
            ? 'Marked as away (Undo)'
            : "Can't attend"}
      </button>
      {error && (
        <span className="dash-away-error" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}
