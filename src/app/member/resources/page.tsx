import Link from 'next/link'
import { createClient } from '@/utils/supabase/server'
import { VIDEO_GUIDES } from '@/lib/video-guides'
import './resources.css'

export default async function MemberResourcesPage() {
  const supabase = await createClient()

  const { data: roles } = await supabase
    .from('roles')
    .select('id, name, slug, description')
    .order('sort_order')

  const chapterGuides = VIDEO_GUIDES.filter((g) => g.number > 0)

  return (
    <main id="main-content" className="resources-main">
      <h1>Role resources</h1>
      <p className="resources-intro">
        Taking on a meeting role? Pick it below for guidance and templates to help you prepare.
      </p>

      <section className="resources-guide-card" aria-labelledby="video-guide-heading">
        <div className="resources-guide-card__header">
          <div>
            <span className="resources-guide-card__eyebrow">New · Video Walkthroughs</span>
            <h2 id="video-guide-heading">Member Portal Video Guide</h2>
            <p>
              Short, calm guides covering logging in, volunteering, tracking ASC speeches,
              uploading scripts safely, leaving private feedback, and installing the phone app
              with offline support — all with English captions.
            </p>
          </div>
          <Link href="/member/resources/guide" className="resources-guide-card__cta">
            Watch Complete Tour →
          </Link>
        </div>

        <ul className="resources-guide-card__chapters" aria-label="Jump to a video chapter">
          {chapterGuides.map((guide) => (
            <li key={guide.slug}>
              <Link
                href={`/member/resources/guide?chapter=${encodeURIComponent(guide.slug)}`}
                className="resources-guide-chip"
              >
                <span>
                  {guide.number}. {guide.shortTitle}
                </span>
                <span className="resources-guide-chip__dur">{guide.durationLabel}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {(roles ?? []).length === 0 ? (
        <p className="resources-empty">No roles have been set up yet — check back soon.</p>
      ) : (
        <div className="resources-grid">
          {(roles ?? []).map((role) => (
            <Link key={role.id} href={`/member/resources/${role.slug}`} className="resources-card">
              <h2>{role.name}</h2>
              <p>{role.description}</p>
              <span className="resources-card__cta">View resources →</span>
            </Link>
          ))}
        </div>
      )}
    </main>
  )
}
