import PortalNav from '@/components/PortalNav'
import PwaProvider from '@/components/pwa/PwaProvider'
import { createClient } from '@/utils/supabase/server'
import { redirect } from 'next/navigation'
import '../portal.css'

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, avatar_url, is_admin')
    .eq('id', user.id)
    .single()

  if (!profile?.full_name) {
    redirect('/onboarding')
  }

  const isAdmin = Boolean(profile.is_admin)

  return (
    <PwaProvider userId={user.id} isAdmin={isAdmin} fullName={profile.full_name}>
      <div className="portal-root">
        <PortalNav
          isAdminView={false}
          isAdmin={isAdmin}
          fullName={profile.full_name}
          avatarUrl={profile.avatar_url}
        />
        {children}
      </div>
    </PwaProvider>
  )
}
