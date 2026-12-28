'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { submitSignup, type SignupData } from './actions'
import EyebrowLabel from '@/components/ui/EyebrowLabel'
import Button from '@/components/ui/Button'
import { mapsUrl, type VenueSettings } from '@/lib/venue'
import './signup.css'

type Meeting = { id: string; meeting_date: string; theme: string | null; meeting_type: string | null }

const HEARD_OPTIONS = ['A friend or family member', 'Social media', 'Local noticeboard', 'Search engine', 'Walked past', 'Other']

function hopeOptions(day: string) {
  return ['Build my confidence', 'Get better at work presentations', 'Meet new people in Winchburgh', 'Practice for a wedding / event', 'Have a go at competitions', `Just have a fun ${day} night`]
}

function formatDay(d: string) {
  const [,, day] = d.split('-')
  return String(parseInt(day, 10))
}
function formatMonth(d: string) {
  const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC']
  return months[parseInt(d.split('-')[1], 10) - 1]
}
function formatFullDate(d: string) {
  const [year, month, day] = d.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
}

function calendarUrl(meeting: Meeting, venue: VenueSettings | null) {
  const date = meeting.meeting_date.replace(/-/g, '')
  const start = `${date}T190000`
  const end = `${date}T210000`
  const title = encodeURIComponent(`Winchburgh Speakers Club — ${meeting.theme || 'Open session'}`)
  const venueName = venue?.venue_name ?? 'Winchburgh Community Centre'
  const venueAddress = venue?.venue_address ?? 'Main Street, Winchburgh, EH52 6QF'
  const location = encodeURIComponent(`${venueName}, ${venueAddress}`)
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${start}/${end}&location=${location}`
}

export default function SignupFlow({
  meetings,
  venue,
  initialMeetingId,
}: {
  meetings: Meeting[]
  venue: VenueSettings | null
  initialMeetingId?: string | null
}) {
  const validInitialMeeting =
    initialMeetingId && meetings.some(m => m.id === initialMeetingId) ? initialMeetingId : ''

  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const doneHeadingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (submitted) {
      doneHeadingRef.current?.focus()
    }
  }, [submitted])

  const [form, setForm] = useState<{
    firstName: string
    lastName: string
    email: string
    phone: string
    heard: string
    experience: '' | 'none' | 'some' | 'lots'
    hopes: string[]
    meetingId: string
    notes: string
  }>({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    heard: '',
    experience: '',
    hopes: [],
    meetingId: validInitialMeeting,
    notes: '',
  })

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm(f => ({ ...f, [k]: v }))

  const validEmail = /\S+@\S+\.\S+/.test(form.email.trim())
  const canSubmit = form.firstName.trim().length > 0 && validEmail

  const selectedMeeting = meetings.find(m => m.id === form.meetingId)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit || submitting) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      const payload: SignupData = {
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email,
        phone: form.phone,
        heard: form.heard,
        experience: form.experience,
        hopes: form.hopes,
        meetingId: form.meetingId,
        notes: form.notes,
      }
      await submitSignup(payload)
      setSubmitted(true)
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <div className="signup-flow">
        <div className="signup-step signup-step--done">
          <div className="signup-done__mark" aria-hidden="true">&#10003;</div>
          <EyebrowLabel tone="gold">{selectedMeeting ? "You're booked in" : "We've got your details"}</EyebrowLabel>
          <h2 ref={doneHeadingRef} tabIndex={-1}>
            Brilliant, <em style={{ fontStyle: 'italic', color: 'oklch(0.55 0.155 60)' }}>{form.firstName}</em>. We&apos;ll see you soon.
          </h2>
          <p style={{ color: 'var(--ink-2)', maxWidth: 480, margin: '0 auto' }}>
            We&apos;ve sent a confirmation to <strong>{form.email}</strong>. No pressure — just turn up and enjoy a welcoming evening.
          </p>

          {selectedMeeting ? (
            <div className="signup-confirmation">
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 16 }}>
                <div className="signup-meeting__badge signup-meeting__badge--active" style={{ width: 56, height: 64, fontSize: 16 }}>
                  <span style={{ fontSize: 28, fontWeight: 600 }}>{formatDay(selectedMeeting.meeting_date)}</span>
                  <span>{formatMonth(selectedMeeting.meeting_date)}</span>
                </div>
                <div>
                  <p className="wsc-eyebrow" style={{ color: 'var(--gold)' }}>Your visit</p>
                  <p style={{ fontFamily: 'var(--serif)', fontSize: 20, fontWeight: 500, color: 'white' }}>{selectedMeeting.theme || 'Open session'}</p>
                  <p style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'oklch(0.78 0.04 240)' }}>{formatFullDate(selectedMeeting.meeting_date)} · {venue?.meeting_time ?? '7:00pm'}</p>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <Button href={calendarUrl(selectedMeeting, venue)}>Add to calendar</Button>
                <Button variant="ghost-light" href={mapsUrl(venue ?? {})}>Get directions</Button>
              </div>
            </div>
          ) : (
            <div style={{ marginTop: 24, display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Button href="/meetings" variant="primary">See upcoming meetings</Button>
              <Button variant="ghost" href={mapsUrl(venue ?? {})}>Get directions</Button>
            </div>
          )}

          <div className="signup-expect wsc-card" style={{ marginTop: 24, textAlign: 'left' }}>
            <p className="wsc-eyebrow" style={{ marginBottom: 16 }}>What to expect</p>
            {[
              'Someone will meet you at the door',
              `Doors open at ${venue?.meeting_doors_time ?? '6:30pm'}, kettle on, meeting starts at ${venue?.meeting_time ?? '7:00pm'}`,
              "You don't have to speak — just watch",
              'Nothing to bring, nothing to pay',
            ].map(item => (
              <div key={item} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--rule-soft)' }}>
                <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--clay-soft)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>&#10003;</span>
                <span style={{ color: 'var(--ink-2)' }}>{item}</span>
              </div>
            ))}
          </div>

          <p style={{ marginTop: 20, fontSize: 14, color: 'var(--ink-3)' }}>
            Already joined the club?{' '}
            <Link href="/register" style={{ color: 'var(--clay)', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3 }}>
              Register for your member account
            </Link>
          </p>
          <p style={{ marginTop: 12, fontSize: 14, color: 'var(--ink-4)' }}>
            Questions? Email us at <a href="mailto:hello@winchburghspeakersclub.uk" style={{ color: 'var(--clay)' }}>hello@winchburghspeakersclub.uk</a>
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="signup-flow">
      <div className="signup-step">
        <EyebrowLabel tone="clay">First visit</EyebrowLabel>
        <h2>Reserve your spot</h2>
        <p className="signup-intro">
          Let us know you&apos;re coming along — no booking required, no pressure to speak, and no card needed.
          Already a club member?{' '}
          <Link href="/register" style={{ color: 'var(--clay)', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3 }}>
            Register here
          </Link>.
        </p>

        <form onSubmit={handleSubmit} className="signup-form">
          <div className="signup-form__row">
            <div className="input-field">
              <label className="wsc-label" htmlFor="firstName">First name <span style={{ color: 'var(--clay)' }}>*</span></label>
              <input
                id="firstName"
                className="wsc-input"
                value={form.firstName}
                onChange={e => set('firstName', e.target.value)}
                placeholder="Your first name"
                autoComplete="given-name"
                maxLength={100}
                required
              />
            </div>
            <div className="input-field">
              <label className="wsc-label" htmlFor="lastName">Last name <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(optional)</span></label>
              <input
                id="lastName"
                className="wsc-input"
                value={form.lastName}
                onChange={e => set('lastName', e.target.value)}
                placeholder="Your last name"
                autoComplete="family-name"
                maxLength={100}
              />
            </div>
          </div>

          <div className="signup-form__row">
            <div className="input-field">
              <label className="wsc-label" htmlFor="email">Email address <span style={{ color: 'var(--clay)' }}>*</span></label>
              <input
                id="email"
                type="email"
                className="wsc-input"
                value={form.email}
                onChange={e => set('email', e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                spellCheck={false}
                maxLength={254}
                required
              />
            </div>
            <div className="input-field">
              <label className="wsc-label" htmlFor="phone">Phone <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(optional)</span></label>
              <input
                id="phone"
                type="tel"
                className="wsc-input"
                value={form.phone}
                onChange={e => set('phone', e.target.value)}
                placeholder="07700 000000"
                autoComplete="tel"
                maxLength={30}
              />
            </div>
          </div>

          {/* Optional meeting selection */}
          <fieldset className="signup-fieldset">
            <legend className="wsc-label" style={{ marginBottom: 10 }}>
              Pick an upcoming meeting <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(optional)</span>
            </legend>
            <div className="signup-meetings">
              {meetings.map(m => {
                const active = form.meetingId === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    className={`signup-meeting${active ? ' signup-meeting--active' : ''}`}
                    onClick={() => set('meetingId', active ? '' : m.id)}
                  >
                    <div className={`signup-meeting__badge${active ? ' signup-meeting__badge--active' : ''}`}>
                      <span>{formatDay(m.meeting_date)}</span>
                      <span>{formatMonth(m.meeting_date)}</span>
                    </div>
                    <div className="signup-meeting__info">
                      <span className="wsc-eyebrow">{m.meeting_type || 'Regular meeting'}</span>
                      <strong style={{ fontFamily: 'var(--serif)', fontSize: 18 }}>{m.theme || 'Open session'}</strong>
                      <span style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'var(--ink-4)' }}>
                        {venue?.meeting_time ?? '7:00pm'} · {venue?.venue_name ?? 'Winchburgh Community Centre'}
                      </span>
                    </div>
                    <div aria-hidden="true" className={`signup-meeting__radio${active ? ' signup-meeting__radio--active' : ''}`}>
                      {active && '✓'}
                    </div>
                  </button>
                )
              })}
              <button
                type="button"
                aria-pressed={form.meetingId === ''}
                className={`signup-meeting signup-meeting--undecided${form.meetingId === '' ? ' signup-meeting--active' : ''}`}
                onClick={() => set('meetingId', '')}
              >
                <div className="signup-meeting__info">
                  <strong style={{ fontSize: 15 }}>Not sure yet — just keep me posted</strong>
                  <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>We&apos;ll email you with venue details and upcoming dates.</span>
                </div>
                <div aria-hidden="true" className={`signup-meeting__radio${form.meetingId === '' ? ' signup-meeting__radio--active' : ''}`}>
                  {form.meetingId === '' && '✓'}
                </div>
              </button>
            </div>
          </fieldset>

          {/* Optional extra info */}
          <details className="signup-optional">
            <summary>Tell us a bit about you <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(optional)</span></summary>
            <div className="signup-optional__body">
              <div>
                <p className="wsc-label" style={{ marginBottom: 10 }}>How much speaking experience do you have?</p>
                <div className="signup-experience">
                  {([
                    ['none', 'Total newcomer', "I've never spoken in front of a group before."],
                    ['some', 'A bit, here and there', "I've done the odd presentation or toast."],
                    ['lots', "I've spoken plenty", 'Presentations, debates, or Toastmasters.'],
                  ] as const).map(([val, title, body]) => {
                    const active = form.experience === val
                    return (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={active}
                        className={`signup-exp-card${active ? ' signup-exp-card--active' : ''}`}
                        onClick={() => set('experience', active ? '' : val)}
                      >
                        {active && <span className="signup-exp-card__check" aria-hidden="true">&#10003;</span>}
                        <h3>{title}</h3>
                        <p>{body}</p>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <p className="wsc-label" style={{ marginBottom: 10 }}>What are you hoping for? <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(pick all that apply)</span></p>
                <div className="signup-chips">
                  {hopeOptions(venue?.meeting_day ?? 'Tuesday').map(o => {
                    const active = form.hopes.includes(o)
                    return (
                      <button
                        key={o}
                        type="button"
                        aria-pressed={active}
                        className={`signup-chip signup-chip--multi${active ? ' signup-chip--multi-active' : ''}`}
                        onClick={() => set('hopes', active ? form.hopes.filter(h => h !== o) : [...form.hopes, o])}
                      >
                        {active && <span aria-hidden="true">✓ </span>}{o}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <p className="wsc-label" style={{ marginBottom: 10 }}>How did you hear about us?</p>
                <div className="signup-chips">
                  {HEARD_OPTIONS.map(o => (
                    <button
                      key={o}
                      type="button"
                      aria-pressed={form.heard === o}
                      className={`signup-chip${form.heard === o ? ' signup-chip--active' : ''}`}
                      onClick={() => set('heard', form.heard === o ? '' : o)}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              </div>

              <div className="input-field">
                <label className="wsc-label" htmlFor="signup-notes">Anything we should know?</label>
                <textarea
                  id="signup-notes"
                  className="wsc-input wsc-textarea"
                  value={form.notes}
                  onChange={e => set('notes', e.target.value)}
                  placeholder="Mobility needs, hearing loop, or just: please don't put me on the spot."
                  rows={3}
                  maxLength={2000}
                />
              </div>
            </div>
          </details>

          {submitError && <p role="alert" className="input-field__error">{submitError}</p>}

          <div>
            <Button type="submit" disabled={!canSubmit || submitting}>
              {submitting ? 'Sending…' : selectedMeeting ? 'Reserve my spot' : "Let us know you're coming"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
