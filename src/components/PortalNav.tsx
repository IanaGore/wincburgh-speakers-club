'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { BookOpen, Calendar, Mic, Shield, User } from 'lucide-react'
import { logout } from '@/app/login/actions'
import { usePwa } from '@/components/pwa/PwaProvider'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { formatLastSynced } from '@/lib/pwa/sync-engine'

const ADMIN_GROUPS = {
  people: [
    { label: 'Members', href: '/admin/members' },
    { label: 'Payments', href: '/admin/payments' },
  ],
  content: [
    { label: 'News', href: '/admin/news' },
    { label: 'Media', href: '/admin/media' },
    { label: 'Resources', href: '/admin/resources' },
  ],
  comms: [
    { label: 'Enquiries', href: '/admin/enquiries' },
    { label: 'Communications', href: '/admin/communications' },
    { label: 'Correspondence', href: '/admin/correspondence' },
  ],
} as const

type GroupKey = keyof typeof ADMIN_GROUPS

const GROUP_LABELS: Record<GroupKey, string> = {
  people: 'People',
  content: 'Content',
  comms: 'Comms',
}

export default function PortalNav({
  isAdminView = false,
  isAdmin = false,
  avatarUrl,
  fullName,
  pendingApprovalsCount = 0,
}: {
  isAdminView?: boolean
  isAdmin?: boolean
  avatarUrl?: string | null
  fullName?: string | null
  pendingApprovalsCount?: number
}) {
  const initials = fullName
    ? fullName.split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase()
    : '?'
  const pathname = usePathname()
  const pwa = usePwa()
  const [openGroup, setOpenGroup] = useState<GroupKey | null>(null)
  const [panelPos, setPanelPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false)

  const pendingCount = pwa?.pendingItems.length ?? 0
  const hasAuthRequired = (pwa?.pendingItems ?? []).some(i => i.status === 'auth_required')
  const connStatus = pwa?.connectionStatus ?? 'online'
  const showDesktopStatusPill = pendingCount > 0 || connStatus !== 'online'
  const lastSyncedLabel = formatLastSynced(pwa?.lastSyncedAt ?? null)

  function isGroupActive(key: GroupKey) {
    return ADMIN_GROUPS[key].some(item => pathname.startsWith(item.href))
  }

  function activeStyle(href: string) {
    return pathname.startsWith(href)
      ? { color: 'var(--ink)', borderBottom: '2px solid var(--clay)', paddingBottom: '2px' }
      : {}
  }

  function toggleGroup(key: GroupKey, e: React.MouseEvent<HTMLButtonElement>) {
    if (openGroup === key) {
      setOpenGroup(null)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    setPanelPos({ top: rect.bottom + 4, left: rect.left })
    setOpenGroup(key)
  }

  async function performLogout() {
    if (pwa) {
      await pwa.clearOfflineDataForLogout()
    }
    await logout()
  }

  function handleLogoutClick(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault()
    if (pendingCount > 0) {
      setConfirmLogoutOpen(true)
      return
    }
    void performLogout()
  }

  function handleStatusClick() {
    if (!pwa) return
    if (pendingCount > 0 || hasAuthRequired) {
      pwa.openPendingDrawer()
      return
    }
    if (connStatus !== 'online') {
      void pwa.refreshPack()
      return
    }
    pwa.openPendingDrawer()
  }

  // Close dropdown on route change
  useEffect(() => {
    const timer = window.setTimeout(() => setOpenGroup(null), 0)
    return () => window.clearTimeout(timer)
  }, [pathname])

  // Close dropdown when clicking outside the nav or pressing Escape
  useEffect(() => {
    if (!openGroup) return
    function handleOutside(e: MouseEvent) {
      const target = e.target as Element
      if (!target.closest('.portal-nav')) {
        setOpenGroup(null)
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpenGroup(null)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [openGroup])

  const statusPillClass = hasAuthRequired
    ? 'pwa-status-pill pwa-status-pill--auth'
    : pendingCount > 0
      ? 'pwa-status-pill pwa-status-pill--pending'
      : connStatus === 'offline'
        ? 'pwa-status-pill pwa-status-pill--offline'
        : connStatus === 'slow'
          ? 'pwa-status-pill pwa-status-pill--slow'
          : 'pwa-status-pill'

  const statusPillText = hasAuthRequired
    ? `Sign in (${pendingCount})`
    : pendingCount > 0
      ? `Pending (${pendingCount})`
      : connStatus === 'offline'
        ? 'Offline'
        : connStatus === 'slow'
          ? 'Slow'
          : 'Online'

  return (
    <>
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <nav
        className="portal-nav"
        aria-label={isAdminView ? 'Admin' : 'Member'}
        style={{
          background: 'var(--paper)',
          position: 'sticky',
          top: 0,
          zIndex: 50,
          borderBottom: '1px solid var(--rule)',
        }}
      >
        <div className="portal-nav__logo" style={{ fontSize: '1.2rem' }}>
          <Link href="/">
            <span className="portal-nav__emoji" aria-hidden="true">🎙️ </span>
            <span className="portal-nav__title-short">Winchburgh</span>
            <span className="portal-nav__title-rest"> Speakers Club</span>
          </Link>
          <span className="portal-nav__section-label" style={{ color: 'var(--ink-3)', marginLeft: '0.5rem', fontWeight: '400', fontSize: '1rem' }}>
            | {isAdminView ? 'Admin' : 'Member'}
          </span>
        </div>

        <div className="portal-nav__links">
          {isAdminView ? (
            <>
              <Link
                href="/admin/meetings"
                style={activeStyle('/admin/meetings')}
                aria-current={pathname.startsWith('/admin/meetings') ? 'page' : undefined}
              >
                Sessions
              </Link>

              {(Object.keys(ADMIN_GROUPS) as GroupKey[]).map(key => (
                <div key={key} className="portal-nav__dropdown-wrapper">
                  <button
                    type="button"
                    className={`portal-nav__dropdown-toggle${isGroupActive(key) ? ' is-active' : ''}`}
                    aria-expanded={openGroup === key}
                    aria-controls={`portal-dropdown-${key}`}
                    onClick={e => toggleGroup(key, e)}
                  >
                    {GROUP_LABELS[key]}
                    {key === 'people' && pendingApprovalsCount > 0 && (
                      <span className="portal-nav__badge" aria-label={`${pendingApprovalsCount} pending approvals`}>
                        {pendingApprovalsCount}
                      </span>
                    )}
                    <span className={`portal-nav__chevron${openGroup === key ? ' is-open' : ''}`} aria-hidden="true">▾</span>
                  </button>
                  {openGroup === key && (
                    <div
                      id={`portal-dropdown-${key}`}
                      className="portal-nav__dropdown-panel"
                      style={{ top: panelPos.top, left: panelPos.left }}
                    >
                      {ADMIN_GROUPS[key].map(item => (
                        <Link
                          key={item.href}
                          href={item.href}
                          className={`portal-nav__dropdown-item${pathname.startsWith(item.href) ? ' is-active' : ''}`}
                          aria-current={pathname.startsWith(item.href) ? 'page' : undefined}
                        >
                          <span>{item.label}</span>
                          {item.href === '/admin/members' && pendingApprovalsCount > 0 && (
                            <span className="portal-nav__badge" aria-label={`${pendingApprovalsCount} pending approvals`}>
                              {pendingApprovalsCount}
                            </span>
                          )}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              <Link
                href="/admin/settings"
                style={activeStyle('/admin/settings')}
                aria-current={pathname.startsWith('/admin/settings') ? 'page' : undefined}
              >
                Settings
              </Link>
              <Link
                href="/admin/usage"
                style={activeStyle('/admin/usage')}
                aria-current={pathname.startsWith('/admin/usage') ? 'page' : undefined}
              >
                Usage
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/member/dashboard"
                style={activeStyle('/member/dashboard')}
                aria-current={pathname.startsWith('/member/dashboard') ? 'page' : undefined}
              >
                Dashboard
              </Link>
              <Link
                href="/member/profile"
                style={activeStyle('/member/profile')}
                aria-current={pathname.startsWith('/member/profile') ? 'page' : undefined}
              >
                Profile
              </Link>
              <Link
                href="/member/speeches"
                style={activeStyle('/member/speeches')}
                aria-current={pathname.startsWith('/member/speeches') ? 'page' : undefined}
              >
                Speeches
              </Link>
              <Link
                href="/member/resources"
                style={activeStyle('/member/resources')}
                aria-current={pathname.startsWith('/member/resources') ? 'page' : undefined}
              >
                Resources
              </Link>
            </>
          )}
        </div>

        <div className="portal-nav__pinned">
          {pwa && (
            <button
              type="button"
              className={`${statusPillClass} portal-nav__status-btn${showDesktopStatusPill ? ' is-always-visible' : ''}`}
              onClick={handleStatusClick}
              title={`Last synced: ${lastSyncedLabel}`}
              aria-label={`${statusPillText}. Last synced ${lastSyncedLabel}`}
            >
              <span className="pwa-status-pill__dot" aria-hidden="true" />
              <span>{statusPillText}</span>
            </button>
          )}
          {isAdmin && (
            <span className="portal-nav__desktop-only">
              {isAdminView ? (
                <Link href="/member/dashboard" style={{ color: 'var(--clay)', fontWeight: 'bold' }}>
                  Member View →
                </Link>
              ) : (
                <Link href="/admin/meetings" style={{ color: 'var(--clay)', fontWeight: 'bold' }}>
                  Admin Tools →
                </Link>
              )}
            </span>
          )}
          <Link
            href="/member/profile"
            className="portal-nav__avatar"
            aria-label={`Profile: ${fullName ?? 'Member'}`}
          >
            {avatarUrl
              ? <img src={avatarUrl} alt="" className="portal-nav__avatar-img" />
              : <span className="portal-nav__avatar-initials" aria-hidden="true">{initials}</span>
            }
          </Link>
          <button
            type="button"
            onClick={handleLogoutClick}
            className="btn-secondary portal-nav__logout"
          >
            Log out
          </button>
        </div>
      </nav>

      {/* Mobile fixed bottom tab bar (<768px) */}
      <nav className="portal-bottom-nav no-print" aria-label="Mobile navigation">
        <Link
          href="/member/dashboard"
          className={`portal-bottom-nav__item${pathname.startsWith('/member/dashboard') ? ' is-active' : ''}`}
          aria-current={pathname.startsWith('/member/dashboard') ? 'page' : undefined}
        >
          <Calendar size={20} aria-hidden="true" />
          <span>Dashboard</span>
        </Link>
        <Link
          href="/member/speeches"
          className={`portal-bottom-nav__item${pathname.startsWith('/member/speeches') ? ' is-active' : ''}`}
          aria-current={pathname.startsWith('/member/speeches') ? 'page' : undefined}
        >
          <Mic size={20} aria-hidden="true" />
          <span>Speeches</span>
        </Link>
        <Link
          href="/member/resources"
          className={`portal-bottom-nav__item${pathname.startsWith('/member/resources') ? ' is-active' : ''}`}
          aria-current={pathname.startsWith('/member/resources') ? 'page' : undefined}
        >
          <BookOpen size={20} aria-hidden="true" />
          <span>Resources</span>
        </Link>
        <Link
          href="/member/profile"
          className={`portal-bottom-nav__item${pathname.startsWith('/member/profile') ? ' is-active' : ''}`}
          aria-current={pathname.startsWith('/member/profile') ? 'page' : undefined}
        >
          <User size={20} aria-hidden="true" />
          <span>Profile</span>
        </Link>
        {isAdmin && (
          <Link
            href="/admin/meetings"
            className={`portal-bottom-nav__item${pathname.startsWith('/admin') ? ' is-active' : ''}`}
            aria-current={pathname.startsWith('/admin') ? 'page' : undefined}
          >
            <Shield size={20} aria-hidden="true" />
            <span>Admin</span>
          </Link>
        )}
      </nav>

      <ConfirmDialog
        open={confirmLogoutOpen}
        title="Unsent offline drafts"
        message={`You have ${pendingCount} unsent draft${pendingCount === 1 ? '' : 's'} waiting to sync. Logging out will discard ${pendingCount === 1 ? 'it' : 'them'} and clear your offline data from this device.`}
        confirmLabel="Discard & Log out"
        cancelLabel="Stay signed in"
        destructive={true}
        onConfirm={() => {
          setConfirmLogoutOpen(false)
          void performLogout()
        }}
        onClose={() => setConfirmLogoutOpen(false)}
      />
    </>
  )
}
