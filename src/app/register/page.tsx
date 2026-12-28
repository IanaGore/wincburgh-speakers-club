import Link from 'next/link'
import { createClient } from '@/utils/supabase/server'
import Wordmark from '@/components/Wordmark'
import { presidentQuote, getPresidentName, PRESIDENT_COLUMNS } from '@/lib/president'
import RegisterForm from './RegisterForm'
import '../login/login.css'
import './register.css'

export const metadata = { title: 'Register | Winchburgh Speakers Club' }

function formatDay(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-GB', { day: 'numeric' })
}

function formatMonth(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-GB', { month: 'short' }).toUpperCase()
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
}

export default async function RegisterPage() {
  const supabase = await createClient()

  const [{ data: meetings }, { data: settings }] = await Promise.all([
    supabase
      .from('meetings')
      .select('id, meeting_date, theme')
      .gte('meeting_date', new Date().toISOString().split('T')[0])
      .order('meeting_date', { ascending: true })
      .limit(1),
    supabase
      .from('site_settings')
      .select(`meeting_time, ${PRESIDENT_COLUMNS}`)
      .eq('id', 1)
      .single(),
  ])

  const nextMeeting = meetings?.[0]
  const presidentName = await getPresidentName(supabase, settings ?? {})

  return (
    <div className="login-page">
      {/* Left: welcome panel */}
      <div className="login-left">
        <div className="login-left__content">
          <Wordmark tone="light" />

          <span className="login-left__eyebrow">Join the member portal</span>
          <h2>Ready to get <em>involved?</em></h2>
          <p className="login-left__sub">
            Create your account to volunteer for meeting roles, track your speaking pathway, and access club guides.
          </p>

          {nextMeeting && (
            <div className="login-meeting-card">
              <div className="login-meeting-card__badge">
                <div className="day">{formatDay(nextMeeting.meeting_date)}</div>
                <div className="month">{formatMonth(nextMeeting.meeting_date)}</div>
              </div>
              <div className="login-meeting-card__info">
                <div className="label">Next meeting</div>
                <div className="title">{nextMeeting.theme || "Members' Meeting"}</div>
                <div className="detail">{formatDate(nextMeeting.meeting_date)} · {settings?.meeting_time ?? '7:00pm'}</div>
              </div>
            </div>
          )}

          <div className="login-left__quote">
            <blockquote>
              {presidentQuote(settings ?? {})}
            </blockquote>
            <cite>— {presidentName}, Club President</cite>
          </div>
        </div>
      </div>

      {/* Right: registration form */}
      <div className="login-right">
        <p className="login-right__new-here">
          Already have an account?{' '}
          <Link href="/login">Sign in</Link>
        </p>
        <div className="login-right__body register-right__body">
          <RegisterForm />
        </div>
      </div>
    </div>
  )
}
