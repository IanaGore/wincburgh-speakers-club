import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createServiceClient } from '@/utils/supabase/service'
import { PORTAL_GUIDES_BUCKET, getVideoGuideBySlug } from '@/lib/video-guides'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params
  const guide = getVideoGuideBySlug(slug)
  if (!guide) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = createServiceClient()
  const { data, error } = await admin.storage
    .from(PORTAL_GUIDES_BUCKET)
    .download(guide.captionsPath)

  if (error || !data) {
    return NextResponse.json({ error: 'Captions not available' }, { status: 404 })
  }

  const vttText = await data.text()
  return new NextResponse(vttText, {
    status: 200,
    headers: {
      'Content-Type': 'text/vtt; charset=utf-8',
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
