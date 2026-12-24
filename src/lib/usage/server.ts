import { createServiceClient } from '@/utils/supabase/service'
import { validateServerUsageEvent, type ServerUsageEvent } from './schema'

/**
 * Records validated daily aggregate usage counters via service-role RPC.
 * Always fails open so analytics errors never interrupt user-facing flows.
 */
export async function recordUsageEvents(events: ServerUsageEvent[]): Promise<void> {
  if (events.length === 0) return

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return
  }

  const payload = []
  for (const ev of events) {
    const res = validateServerUsageEvent(ev)
    if (res.ok) {
      payload.push(res.data)
    } else {
      console.warn('[usage] Dropping invalid server usage event:', res.error)
    }
  }

  if (payload.length === 0) return

  try {
    const supabase = createServiceClient()
    const { error } = await supabase.rpc('increment_usage_stats', { p_events: payload })
    if (error) {
      console.warn('[usage] Failed to increment usage stats:', error.message)
    }
  } catch (err) {
    console.warn('[usage] Unexpected error recording usage stats:', err)
  }
}

export async function recordUsageEvent(event: ServerUsageEvent): Promise<void> {
  await recordUsageEvents([event])
}
