'use client'
import { useActionState } from 'react'
import { sendContactMessage } from './actions'
import Button from '@/components/ui/Button'

const initialState: { success: boolean; error: string | null } = { success: false, error: null }

export default function ContactForm() {
  const [state, formAction, pending] = useActionState(sendContactMessage, initialState)

  if (state.success) {
    return (
      <div className="contact-success" role="status">
        <p className="contact-success__message">Message sent. We&apos;ll be in touch shortly.</p>
      </div>
    )
  }

  return (
    <form action={formAction} className="contact-form">
      {/* Honeypot — bots fill this; real users never see it */}
      <div style={{ position: 'absolute', left: '-9999px', top: 'auto', width: 1, height: 1, overflow: 'hidden' }} aria-hidden="true">
        <input tabIndex={-1} name="website" type="text" autoComplete="off" />
      </div>
      <div className="contact-form__row">
        <div className="input-field">
          <label className="wsc-label" htmlFor="name">Your name</label>
          <input id="name" name="name" type="text" className="wsc-input" autoComplete="name" required placeholder="First name is fine" />
        </div>
        <div className="input-field">
          <label className="wsc-label" htmlFor="email">Email address</label>
          <input id="email" name="email" type="email" className="wsc-input" autoComplete="email" spellCheck={false} required placeholder="you@example.com" />
        </div>
      </div>
      <div className="input-field">
        <label className="wsc-label" htmlFor="phone">Phone <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(optional)</span></label>
        <input id="phone" name="phone" type="tel" className="wsc-input" autoComplete="tel" placeholder="07700 000000" />
      </div>
      <div className="input-field">
        <label className="wsc-label" htmlFor="topic">What&apos;s it about?</label>
        <select id="topic" name="topic" className="wsc-input">
          <option value="general">General enquiry</option>
          <option value="visit">I&apos;d like to visit</option>
          <option value="membership">Membership question</option>
          <option value="venue">Venue / accessibility</option>
          <option value="other">Something else</option>
        </select>
      </div>
      <div className="input-field">
        <label className="wsc-label" htmlFor="message">Your message</label>
        <textarea id="message" name="message" className="wsc-input wsc-textarea" required rows={5} placeholder="What would you like to know?" />
      </div>
      <label className="contact-form__checkbox" htmlFor="sms_ok">
        <input type="checkbox" name="sms_ok" id="sms_ok" />
        <span>It&apos;s OK to text me back on the number above</span>
      </label>
      {state.error && <p role="alert" className="input-field__error">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? 'Sending…' : 'Send message'}
      </Button>
    </form>
  )
}
