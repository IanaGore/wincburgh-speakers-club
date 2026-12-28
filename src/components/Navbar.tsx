'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import Wordmark from './Wordmark'
import { Menu, X } from 'lucide-react'
import './Navbar.css'

export default function Navbar({ portalHref, meetingShort, freeVisitsLabel }: { portalHref?: string; meetingShort?: string; freeVisitsLabel?: string }) {
  const [open, setOpen] = useState(false)
  const loginHref = portalHref ?? '/login'
  const loginLabel = portalHref ? 'Go to portal' : 'Member login'

  useEffect(() => {
    if (!open) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open])

  return (
    <header className="navbar-wrap">
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <div className="nav-ribbon">
        <span>{meetingShort ?? 'Tuesday meetings · 7:00pm · Winchburgh Community Centre'}</span>
        <span>{freeVisitsLabel ?? 'First visit free'}</span>
      </div>
      <nav className="navbar" aria-label="Primary">
        <Wordmark />
        <button
          type="button"
          className="navbar__hamburger"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls="primary-nav-links"
          onClick={() => setOpen(o => !o)}
        >
          {open ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>
        <ul id="primary-nav-links" className={`navbar__links${open ? ' navbar__links--open' : ''}`}>
          {[['/', 'Home'], ['/about', 'About'], ['/meetings', 'Meetings'], ['/news', 'News'], ['/get-started', 'Get started']].map(([href, label]) => (
            <li key={href}><Link href={href} onClick={() => setOpen(false)}>{label}</Link></li>
          ))}
          {!portalHref && (
            <li className="navbar__links-register"><Link href="/register" onClick={() => setOpen(false)}>Register</Link></li>
          )}
          <li className="navbar__links-login"><Link href={loginHref} onClick={() => setOpen(false)}>{loginLabel}</Link></li>
        </ul>
        <div className="navbar__actions">
          {!portalHref && (
            <Link href="/register" className="navbar__register">Register</Link>
          )}
          <Link href={loginHref} className="navbar__login wsc-btn wsc-btn-sm">{loginLabel}</Link>
        </div>
      </nav>
    </header>
  )
}
