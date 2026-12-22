'use client'

import { useState, useTransition } from 'react'
import { updateFeedbackNotificationPreference } from './actions'

export default function NotificationToggle({
  initialEnabled,
}: {
  initialEnabled: boolean
}) {
  const [enabled, setEnabled] = useState(initialEnabled)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleChange(next: boolean) {
    setEnabled(next)
    setStatusMessage(null)

    const fd = new FormData()
    fd.set('notify_speech_feedback', next ? 'true' : 'false')

    startTransition(async () => {
      try {
        const res = await updateFeedbackNotificationPreference(fd)
        if (res.error) {
          setEnabled(!next)
          setStatusMessage(res.error)
          return
        }
        setStatusMessage(next ? 'Feedback emails turned on.' : 'Feedback emails turned off.')
        setTimeout(() => setStatusMessage(null), 3000)
      } catch {
        setEnabled(!next)
        setStatusMessage('Could not save email preference.')
      }
    })
  }

  return (
    <div className="notify-toggle no-print">
      <label className="notify-toggle__label" htmlFor="notify-speech-feedback-toggle">
        <input
          id="notify-speech-feedback-toggle"
          type="checkbox"
          checked={enabled}
          disabled={isPending}
          onChange={e => handleChange(e.target.checked)}
          className="notify-toggle__checkbox"
        />
        <span>Email me when I get feedback</span>
      </label>
      {statusMessage && (
        <span role="status" className="notify-toggle__status">
          {statusMessage}
        </span>
      )}
    </div>
  )
}
