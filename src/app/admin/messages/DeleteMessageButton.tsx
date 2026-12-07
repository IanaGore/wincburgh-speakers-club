'use client'

import { useRef, useState } from 'react'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { deleteMessage } from './actions'

export default function DeleteMessageButton({ messageId }: { messageId: string }) {
  const formRef = useRef<HTMLFormElement>(null)
  const [open, setOpen] = useState(false)

  return (
    <form ref={formRef} action={deleteMessage}>
      <input type="hidden" name="message_id" value={messageId} />
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="wsc-btn wsc-btn-sm wsc-btn-ghost"
      >
        Delete
      </button>
      <ConfirmDialog
        open={open}
        title="Delete message?"
        message="Delete this message? This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => formRef.current?.requestSubmit()}
        onClose={() => setOpen(false)}
      />
    </form>
  )
}
