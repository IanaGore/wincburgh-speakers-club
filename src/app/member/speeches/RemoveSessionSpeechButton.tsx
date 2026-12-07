'use client'

import { useRef, useState } from 'react'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { dropRole } from '@/app/member/dashboard/actions'

export default function RemoveSessionSpeechButton({ assignmentId }: { assignmentId: string }) {
  const formRef = useRef<HTMLFormElement>(null)
  const [open, setOpen] = useState(false)

  return (
    <form ref={formRef} action={dropRole}>
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <button type="button" onClick={() => setOpen(true)} className="speech-delete-btn">
        Remove
      </button>
      <ConfirmDialog
        open={open}
        title="Remove session speech?"
        message="Remove this speech from your tracker? The slot will become available again."
        confirmLabel="Remove"
        destructive
        onConfirm={() => formRef.current?.requestSubmit()}
        onClose={() => setOpen(false)}
      />
    </form>
  )
}
