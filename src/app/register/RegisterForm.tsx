'use client'

import { useActionState } from 'react'
import Link from 'next/link'
import Input from '@/components/ui/Input'
import Button from '@/components/ui/Button'
import EyebrowLabel from '@/components/ui/EyebrowLabel'
import { registerMember } from './actions'
import type { RegisterState } from './validation'

const initialState: RegisterState = { success: false, error: null }

export default function RegisterForm() {
  const [state, formAction, pending] = useActionState(registerMember, initialState)

  if (state.success) {
    return (
      <div className="register-success" role="status">
        <div className="register-success__mark" aria-hidden="true">&#10003;</div>
        <EyebrowLabel tone="gold">Registration received</EyebrowLabel>
        <h1>
          You&apos;re registered, <em>{state.firstName ?? 'welcome'}</em> — awaiting committee approval.
        </h1>
        <p className="register-success__body">
          We&apos;ve received your details and sent a confirmation email. As soon as a committee member confirms your membership, we&apos;ll email you so you can sign in straight away.
        </p>
        <div className="register-success__actions">
          <Button href="/" variant="primary">Back to homepage</Button>
          <Button href="/meetings" variant="ghost">See upcoming meetings</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="login-form register-form-wrap">
      <EyebrowLabel tone="clay">Member portal</EyebrowLabel>
      <h1>Create your account</h1>
      <p className="login-form__sub">
        Already joined the club? Register below and a committee member will approve your access shortly.
      </p>

      {state.error && (
        <div role="alert" className="login-form__error">
          <p>{state.error}</p>
          {state.duplicate && (
            <p className="register-error-links">
              <Link href="/login">Sign in</Link>
              <span aria-hidden="true"> · </span>
              <Link href="/forgot-password">Reset password</Link>
            </p>
          )}
        </div>
      )}

      <form action={formAction} className="register-form">
        {/* Honeypot — bots fill this; real users never see it */}
        <div
          style={{ position: 'absolute', left: '-9999px', top: 'auto', width: 1, height: 1, overflow: 'hidden' }}
          aria-hidden="true"
        >
          <input tabIndex={-1} name="website" type="text" autoComplete="off" />
        </div>

        <div className="register-form__row">
          <Input
            id="first_name"
            name="first_name"
            label="First name *"
            type="text"
            autoComplete="given-name"
            maxLength={100}
            required
            placeholder="Your first name"
          />
          <Input
            id="last_name"
            name="last_name"
            label="Last name *"
            type="text"
            autoComplete="family-name"
            maxLength={100}
            required
            placeholder="Your last name"
          />
        </div>

        <Input
          id="email"
          name="email"
          label="Email address *"
          type="email"
          autoComplete="email"
          spellCheck={false}
          maxLength={254}
          required
          placeholder="you@example.com"
        />

        <Input
          id="password"
          name="password"
          label="Choose a password *"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
          placeholder="At least 8 characters"
        />

        <Input
          id="phone"
          name="phone"
          label="Phone (optional)"
          type="tel"
          autoComplete="tel"
          maxLength={30}
          placeholder="07700 000000"
        />

        <div className="input-field">
          <label className="wsc-label" htmlFor="note">
            Short note <span className="register-optional">(optional)</span>
          </label>
          <textarea
            id="note"
            name="note"
            className="wsc-textarea register-note"
            maxLength={500}
            rows={3}
            placeholder="Anything to help us recognise you, such as when you joined"
          />
        </div>

        <button type="submit" disabled={pending} className="login-form__submit">
          {pending ? 'Submitting registration…' : 'Create my account'}
        </button>
      </form>

      <p className="login-form__help">
        Already have an account?{' '}
        <Link href="/login" className="register-inline-link">Sign in</Link>
      </p>
      <p className="login-form__help register-help-secondary">
        Not a member yet?{' '}
        <Link href="/get-started?intent=attend" className="register-inline-link">Come to a meeting</Link>
      </p>
    </div>
  )
}
