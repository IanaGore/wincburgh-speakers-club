import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { createServiceClient } from '@/utils/supabase/service'
import EyebrowLabel from '@/components/ui/EyebrowLabel'
import {
  PORTAL_GUIDES_BUCKET,
  VIDEO_GUIDES,
  type VideoGuideSlug,
  resolveVideoGuideSlug,
} from '@/lib/video-guides'
import VideoGuidePlayer from './VideoGuidePlayer'
import './video-guide.css'

export default async function VideoGuidePage({
  searchParams,
}: {
  searchParams: Promise<{ chapter?: string }>
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { chapter } = await searchParams
  const activeGuide = resolveVideoGuideSlug(chapter)

  let videoUrl: string | null = null
  const posterUrls = Object.fromEntries(
    VIDEO_GUIDES.map((g) => [g.slug, null]),
  ) as Record<VideoGuideSlug, string | null>

  try {
    const admin = createServiceClient()
    const [videoSign, ...posterSigns] = await Promise.all([
      admin.storage.from(PORTAL_GUIDES_BUCKET).createSignedUrl(activeGuide.videoPath, 3600),
      ...VIDEO_GUIDES.map((g) =>
        admin.storage.from(PORTAL_GUIDES_BUCKET).createSignedUrl(g.posterPath, 3600),
      ),
    ])
    videoUrl = videoSign.data?.signedUrl ?? null
    VIDEO_GUIDES.forEach((g, idx) => {
      posterUrls[g.slug] = posterSigns[idx]?.data?.signedUrl ?? null
    })
  } catch (err) {
    console.error('Failed to sign video guide URL:', err)
  }

  return (
    <main id="main-content" className="vg-page">
      <Link href="/member/resources" className="vg-breadcrumb">
        ← Back to Role Resources
      </Link>

      <header className="vg-header">
        <EyebrowLabel>Member Guide</EyebrowLabel>
        <h1>Member Portal Video Guide</h1>
        <p className="vg-header__lead">
          Short, calm walkthroughs showing how to use every part of the portal — with closed
          captions and clickable transcripts.
        </p>
      </header>

      <VideoGuidePlayer
        activeGuide={activeGuide}
        guides={VIDEO_GUIDES}
        videoUrl={videoUrl}
        posterUrl={posterUrls[activeGuide.slug]}
        posterUrls={posterUrls}
      />
    </main>
  )
}
