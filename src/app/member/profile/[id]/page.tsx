import { createClient } from '@/utils/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getPathwayLabel } from '@/lib/pathways'

export default async function PublicProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = await params
  const profileId = resolvedParams.id
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', profileId)
    .single()

  if (!profile) {
    return (
      <div style={{ padding: '4rem 5%', textAlign: 'center' }}>
        <h1>Profile Not Found</h1>
        <Link href="/member/dashboard" style={{ color: 'var(--primary)' }}>Return to Dashboard</Link>
      </div>
    )
  }

  const { data: speeches } = await supabase
    .from('speeches')
    .select(`
      id, title, pathway, speech_date, target_length, actual_length,
      status, evaluation_outcome, feedback_notes, evaluation_strengths,
      evaluator:profiles!speeches_evaluator_id_fkey(full_name)
    `)
    .eq('member_id', profileId)
    .order('speech_date', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })

  const sortedSpeeches = speeches ?? []
  const userRoles = profile?.club_roles || []

  return (
    <div style={{ padding: 'clamp(2rem, 5vw, 4rem) 5%', flex: 1, maxWidth: '1200px', margin: '0 auto', width: '100%' }}>
      <div style={{ marginBottom: '2rem' }}>
        <Link href="/member/dashboard" style={{ color: 'var(--primary)', fontSize: '0.9rem', textDecoration: 'none' }}>&larr; Back to Dashboard</Link>
      </div>

      <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {/* Profile Card */}
        <div style={{ flex: '1 1 350px', background: 'var(--card-bg)', padding: 'clamp(1.5rem, 4vw, 2rem)', borderRadius: '16px', border: '1px solid var(--card-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '2rem' }}>
            <div style={{ width: '80px', height: '80px', borderRadius: '50%', background: profile?.avatar_url ? `url(${profile.avatar_url}) center/cover` : 'rgba(14, 165, 233, 0.2)', border: '2px solid var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '2rem' }}>
              {!profile?.avatar_url && '👤'}
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.2rem' }}>{profile?.full_name || 'Member'}</h3>
              <p style={{ margin: 0, color: '#94a3b8', fontSize: '0.9rem' }}>Club Member</p>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <label style={{ fontSize: '0.9rem', color: '#94a3b8', marginBottom: '0.5rem' }}>Club Positions</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {userRoles.length === 0 ? (
                <span style={{ color: '#94a3b8', fontSize: '0.85rem', fontStyle: 'italic' }}>No roles assigned</span>
              ) : (
                userRoles.map((role: string) => (
                  <span key={role} style={{ background: 'rgba(14, 165, 233, 0.2)', color: 'var(--primary)', padding: '0.4rem 0.8rem', borderRadius: '12px', fontSize: '0.85rem', border: '1px solid rgba(14, 165, 233, 0.3)' }}>
                    {role}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Speeches Track */}
        <div style={{ flex: '2 1 500px', background: 'var(--card-bg)', padding: 'clamp(1.5rem, 4vw, 2rem)', borderRadius: '16px', border: '1px solid var(--card-border)' }}>
          <h2 style={{ fontSize: '1.5rem', marginBottom: '0.5rem', color: 'var(--primary)' }}>Education Track</h2>
          <p style={{ color: '#94a3b8', marginBottom: '2rem', fontSize: '0.9rem' }}>A record of the speeches by {profile.full_name || 'this member'}.</p>

          {sortedSpeeches.length === 0 ? (
            <div style={{ padding: '3rem', border: '1px dashed var(--card-border)', borderRadius: '12px', textAlign: 'center', color: '#94a3b8' }}>
              <div style={{ fontSize: '2rem', marginBottom: '1rem' }}>🎤</div>
              No speeches recorded yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {sortedSpeeches.map((speech: any) => {
                const evaluatorName = Array.isArray(speech.evaluator)
                  ? speech.evaluator[0]?.full_name
                  : speech.evaluator?.full_name
                const evalSummary = speech.evaluation_strengths || speech.feedback_notes
                return (
                  <div key={speech.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1.2rem', borderRadius: '12px', background: 'rgba(0,0,0,0.2)', border: '1px solid var(--card-border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                      <div>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.45rem' }}>
                          {speech.pathway && (
                            <span style={{ display: 'inline-block', background: 'rgba(14, 165, 233, 0.14)', color: 'var(--primary)', padding: '0.2rem 0.6rem', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold' }}>
                              {getPathwayLabel(speech.pathway)}
                            </span>
                          )}
                          {(speech.evaluation_outcome === 'passed' || speech.status === 'passed') && (
                            <span style={{ display: 'inline-block', background: 'rgba(16, 185, 129, 0.16)', color: '#34d399', padding: '0.2rem 0.6rem', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold' }}>
                              Passed
                            </span>
                          )}
                          {(speech.evaluation_outcome === 'retry' || speech.status === 'retry') && (
                            <span style={{ display: 'inline-block', background: 'rgba(245, 158, 11, 0.16)', color: '#fbbf24', padding: '0.2rem 0.6rem', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold' }}>
                              Try again
                            </span>
                          )}
                        </div>
                        <h3 style={{ margin: 0, fontSize: '1.1rem' }}>{speech.title || 'Untitled Speech'}</h3>
                        {evaluatorName && (
                          <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: '#94a3b8' }}>
                            Evaluator: {evaluatorName}
                          </p>
                        )}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <p style={{ margin: 0, fontSize: '0.85rem', color: '#cbd5e1' }}>
                          {speech.speech_date
                            ? new Date(`${speech.speech_date}T00:00:00Z`).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
                            : 'No date'}
                        </p>
                        {(speech.actual_length || speech.target_length) && (
                          <p style={{ margin: 0, fontSize: '0.8rem', color: '#94a3b8', marginTop: '0.2rem' }}>
                            {speech.actual_length || speech.target_length}
                          </p>
                        )}
                      </div>
                    </div>
                    {evalSummary && (
                      <p style={{ margin: '0.35rem 0 0', fontSize: '0.86rem', color: '#cbd5e1', borderLeft: '2px solid var(--primary)', paddingLeft: '0.75rem' }}>
                        {evalSummary.length > 220 ? `${evalSummary.slice(0, 217)}…` : evalSummary}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
