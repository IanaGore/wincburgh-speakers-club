'use client'

import { useState } from 'react'
import { formatMeetingAgendaText, type AgendaAssignment } from '@/lib/agenda-format'

export default function CopyAgendaButton({
  meeting,
}: {
  meeting: {
    meeting_date: string
    theme?: string | null
    agenda_notes?: string | null
    meeting_assignments?: AgendaAssignment[]
  }
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    const text = formatMeetingAgendaText(meeting)
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      alert('Programme ready — please copy manually if clipboard access was blocked.')
    }
  }

  return (
    <button type="button" onClick={handleCopy} className="wsc-btn wsc-btn-sm wsc-btn-ghost">
      {copied ? 'Copied!' : 'Copy Programme'}
    </button>
  )
}
