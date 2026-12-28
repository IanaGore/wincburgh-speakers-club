'use client'

import { useEffect, useId, useRef } from 'react'
import './ConfirmDialog.css'

export interface ConfirmDialogProps {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  children?: React.ReactNode
  onConfirm: () => void
  onClose: () => void
}

/**
 * Accessible native modal confirmation dialog using `<dialog>.showModal()`.
 * Relies on the browser for focus containment, inert background, top layer,
 * and Escape / back-gesture dismissal.
 */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  children,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descId = useId()

  const onConfirmRef = useRef(onConfirm)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onConfirmRef.current = onConfirm
    onCloseRef.current = onClose
  }, [onConfirm, onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    function handleClose() {
      if (!dialog) return
      const result = dialog.returnValue
      dialog.returnValue = ''
      onCloseRef.current()
      if (result === 'confirm') {
        onConfirmRef.current()
      }
    }

    dialog.addEventListener('close', handleClose)

    // Light-dismiss fallback for browsers lacking <dialog closedby="any"> (e.g. Safari)
    let cleanupBackdrop: (() => void) | undefined
    if (
      typeof HTMLDialogElement !== 'undefined' &&
      !('closedBy' in HTMLDialogElement.prototype)
    ) {
      let pressedOutside = false
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect()
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
      }
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e)
      }
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close()
        }
        pressedOutside = false
      }
      dialog.addEventListener('pointerdown', onPointerDown)
      dialog.addEventListener('pointerup', onPointerUp)
      cleanupBackdrop = () => {
        dialog.removeEventListener('pointerdown', onPointerDown)
        dialog.removeEventListener('pointerup', onPointerUp)
      }
    }

    return () => {
      dialog.removeEventListener('close', handleClose)
      cleanupBackdrop?.()
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="wsc-dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <h1 id={titleId} className="wsc-dialog__title">
        {title}
      </h1>
      <p id={descId} className="wsc-dialog__message">
        {message}
      </p>
      {children}
      <form method="dialog" className="wsc-dialog__actions">
        <button
          type="submit"
          value="cancel"
          autoFocus
          className="wsc-btn wsc-btn-sm wsc-btn-ghost"
        >
          {cancelLabel}
        </button>
        <button
          type="submit"
          value="confirm"
          className={`wsc-btn wsc-btn-sm ${
            destructive ? 'wsc-dialog__confirm--danger' : 'wsc-btn-primary'
          }`}
        >
          {confirmLabel}
        </button>
      </form>
    </dialog>
  )
}
