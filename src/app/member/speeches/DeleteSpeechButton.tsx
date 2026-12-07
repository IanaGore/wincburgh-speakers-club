'use client'

import { useRef, useState } from 'react'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { deleteSpeech } from './actions'

export default function DeleteSpeechButton({ speechId }: { speechId: string }) {
  const formRef = useRef<HTMLFormElement>(null)
  const [open, setOpen] = useState(false)

  return (
    <form ref={formRef} action={deleteSpeech}>
      <input type="hidden" name="speechId" value={speechId} />
      <button type="button" onClick={() => setOpen(true)} className="speech-delete-btn">
        Delete
      </button>
      <ConfirmDialog
        open={open}
        title="Delete speech entry?"
        message="Delete this speech entry? This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => formRef.current?.requestSubmit()}
        onClose={() => setOpen(false)}
      />
    </form>
  )
}
