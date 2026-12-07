'use client'

import { useRef, useState } from 'react'
import ConfirmDialog from '@/components/ui/ConfirmDialog'

export default function RemoveRoleButton({ assignmentId, meetingId, actionFn }: {
  assignmentId: string
  meetingId: string
  actionFn: (formData: FormData) => Promise<void>
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const [open, setOpen] = useState(false)

  return (
    <form ref={formRef} action={actionFn}>
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <input type="hidden" name="meetingId" value={meetingId} />
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="wsc-btn wsc-btn-sm wsc-btn-ghost"
      >
        Remove
      </button>
      <ConfirmDialog
        open={open}
        title="Remove role?"
        message="Remove this role? This cannot be undone."
        confirmLabel="Remove"
        destructive
        onConfirm={() => formRef.current?.requestSubmit()}
        onClose={() => setOpen(false)}
      />
    </form>
  )
}
