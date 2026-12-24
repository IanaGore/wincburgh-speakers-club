import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { isBotOrPrefetchRequest, isSameOriginRequest } from '@/lib/usage/classify'
import { validateClientUsageBatch, type ServerUsageEvent, type UsageActorRole } from '@/lib/usage/schema'
import { recordUsageEvents } from '@/lib/usage/server'

const MAX_BODY_BYTES = 16 * 1024

export async function POST(request: NextRequest) {
  if (
    !isSameOriginRequest({
      origin: request.headers.get('origin'),
      host: request.headers.get('host'),
      secFetchSite: request.headers.get('sec-fetch-site'),
    })
  ) {
    return NextResponse.json({ error: 'Cross-origin requests are not allowed' }, { status: 403 })
  }

  if (
    isBotOrPrefetchRequest({
      userAgent: request.headers.get('user-agent'),
      purpose: request.headers.get('purpose'),
      secPurpose: request.headers.get('sec-purpose'),
      nextRouterPrefetch: request.headers.get('next-router-prefetch'),
    })
  ) {
    return new NextResponse(null, { status: 204 })
  }

  let rawText: string
  try {
    rawText = await request.text()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  if (rawText.length === 0 || rawText.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Invalid payload size' }, { status: 400 })
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const validation = validateClientUsageBatch(parsed)
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 })
  }

  const publicEvents = validation.data.filter((e) => e.scope === 'public')
  const portalEvents = validation.data.filter((e) => e.scope === 'portal')

  const serverEvents: ServerUsageEvent[] = publicEvents.map((e) => ({
    scope: 'public',
    actor_role: 'public',
    event_type: e.event_type,
    dimension_key: e.dimension_key,
    dimension_value: e.dimension_value,
    delta: e.delta,
  }))

  if (portalEvents.length > 0) {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      if (publicEvents.length === 0) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      }
    } else {
      const { data: profile } = await supabase
        .from('profiles')
        .select('is_admin')
        .eq('id', user.id)
        .single()

      const actorRole: UsageActorRole = profile?.is_admin ? 'admin' : 'member'
      for (const e of portalEvents) {
        serverEvents.push({
          scope: 'portal',
          actor_role: actorRole,
          event_type: e.event_type,
          dimension_key: e.dimension_key,
          dimension_value: e.dimension_value,
          delta: e.delta,
        })
      }
    }
  }

  await recordUsageEvents(serverEvents)

  return new NextResponse(null, { status: 204 })
}
