import PortalNav from '@/components/PortalNav'
import PwaProvider from '@/components/pwa/PwaProvider'
import { createClient } from '@/utils/supabase/server'
import { redirect } from 'next/navigation'
import '../portal.css'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const [{ data: profile }, { count: pendingApprovalsCount }] = await Promise.all([
    supabase
      .from('profiles')
      .select('full_name, avatar_url, is_admin')
      .eq('id', user.id)
      .single(),
    supabase
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .eq('approval_status', 'pending'),
  ])

  if (!profile?.full_name) {
    redirect('/onboarding')
  }

  if (!profile?.is_admin) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--paper)', fontFamily: 'var(--sans)', padding: '4rem', textAlign: 'center' }}>
        <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 500, fontSize: 32, color: 'var(--ink)', marginBottom: '1rem' }}>Access Denied</h1>
        <p style={{ color: 'var(--ink-3)', marginBottom: '2rem' }}>You must be an administrator to view this page.</p>
        <a href="/member/dashboard" className="wsc-btn wsc-btn-primary">Return to Dashboard</a>
      </div>
    )
  }

  return (
    <PwaProvider userId={user.id} isAdmin={true} fullName={profile.full_name}>
      <div className="portal-root" style={{ minHeight: '100vh', background: 'var(--paper)', fontFamily: 'var(--sans)' }}>
        <PortalNav
          isAdminView={true}
          isAdmin={true}
          fullName={profile.full_name}
          avatarUrl={profile.avatar_url}
          pendingApprovalsCount={pendingApprovalsCount ?? 0}
        />
        <main id="main-content" className="admin-main">
          {children}
        </main>
      </div>
    </PwaProvider>
  )
}
