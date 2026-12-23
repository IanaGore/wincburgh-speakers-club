'use client'

import { useState, useTransition } from 'react'
import { getFaro } from '@/lib/faro'
import { usePwa } from '@/components/pwa/PwaProvider'
import { dropRole } from './actions'

interface DropRoleButtonProps {
  assignmentId: string
  meetingId: string
}

export default function DropRoleButton({ assignmentId, meetingId }: DropRoleButtonProps) {
  const [, startTransition] = useTransition()
  const [offlineMsg, setOfflineMsg] = useState<string | null>(null)
  const pwa = usePwa()

  function handleDrop(formData: FormData) {
    setOfflineMsg(null)
    if (
      (typeof navigator !== 'undefined' && !navigator.onLine) ||
      pwa?.connectionStatus === 'offline'
    ) {
      setOfflineMsg("You're offline — dropping a role requires a connection.")
      return
    }
    startTransition(async () => {
      try {
        await dropRole(formData)
        getFaro()?.api.pushEvent('volunteer_dropped', { meetingId, roleId: assignmentId })
      } catch {
        setOfflineMsg('Could not reach the server — please try again when connected.')
      }
    })
  }

  return (
    <form action={handleDrop} style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.25rem' }}>
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <button type="submit" className="dash-drop-btn">Drop out</button>
      {offlineMsg && (
        <span role="alert" className="pwa-inline-offline-note">
          {offlineMsg}
        </span>
      )}
    </form>
  )
}
