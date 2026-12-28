'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { getFaro } from '@/lib/faro'
import { login } from './actions'

interface LoginFormProps {
  error?: string
  pending?: boolean
  message?: string
}

export default function LoginForm({ error, pending, message }: LoginFormProps) {
  useEffect(() => {
    if (error) {
      getFaro()?.api.pushEvent('auth_error', { reason: error })
    }
  }, [error])

  const [showPw, setShowPw] = useState(false)

  return (
    <div className="login-form">
      <span className="wsc-eyebrow">Member portal</span>
      <h1>Sign in to your portal</h1>
      <p className="login-form__sub">
        Good to have you back. Sign in with your email and password below.
      </p>

      {pending && (
        <div role="status" className="login-form__info">
          Your account is awaiting committee approval — we&apos;ll email you as soon as it&apos;s ready.
        </div>
      )}
      {message && !pending && (
        <div role="status" className="login-form__info">
          {message}
        </div>
      )}
      {error && <div role="alert" className="login-form__error">{error}</div>}

      <form>
        <div className="login-form__fields">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label htmlFor="email" className="wsc-label">Email address</label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              spellCheck={false}
              className="wsc-input"
              placeholder="you@example.com"
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label htmlFor="password" className="wsc-label">Password</label>
            <div style={{ position: 'relative' }}>
              <input
                id="password"
                name="password"
                type={showPw ? 'text' : 'password'}
                required
                autoComplete="current-password"
                className="wsc-input"
                style={{ paddingRight: 48 }}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                aria-pressed={showPw}
                style={{
                  position: 'absolute',
                  right: 14,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--ink-3)',
                  fontSize: 18,
                  lineHeight: 1,
                  padding: 4,
                }}
              >
                <span aria-hidden="true">{showPw ? '🙈' : '👁'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="login-form__forgot">
          <Link href="/forgot-password">Forgotten your password?</Link>
        </div>

        <label className="login-form__keep">
          <input type="checkbox" name="remember" />
          Keep me signed in
        </label>

        <button type="submit" formAction={login} className="login-form__submit">
          Sign in
        </button>
      </form>

      <p className="login-form__help">
        Already a club member without a login?{' '}
        <Link href="/register" style={{ color: 'var(--clay)', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3 }}>
          Register for an account
        </Link>
      </p>
      <p className="login-form__help" style={{ marginTop: 8 }}>
        Not a member yet?{' '}
        <Link href="/get-started?intent=attend" style={{ color: 'var(--clay)', textDecoration: 'underline', textUnderlineOffset: 3 }}>
          Come to a meeting
        </Link>
      </p>
    </div>
  )
}
