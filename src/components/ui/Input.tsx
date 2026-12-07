'use client'
import { useState, InputHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  id: string
  error?: string
}

export default function Input({ label, id, error, type, style, ...props }: InputProps) {
  const [showPw, setShowPw] = useState(false)
  const isPassword = type === 'password'
  const inputType = isPassword ? (showPw ? 'text' : 'password') : type
  const errorId = `${id}-error`

  return (
    <div className="input-field">
      <label className="wsc-label" htmlFor={id}>{label}</label>
      <div style={{ position: 'relative' }}>
        <input
          id={id}
          type={inputType}
          className="wsc-input"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          style={isPassword ? { paddingRight: 48, ...style } : style}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            className="input-field__eye"
            aria-label={showPw ? 'Hide password' : 'Show password'}
            aria-pressed={showPw}
            onClick={() => setShowPw(v => !v)}
          >
            {showPw ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        )}
      </div>
      {error && <p id={errorId} role="alert" className="input-field__error">{error}</p>}
    </div>
  )
}
