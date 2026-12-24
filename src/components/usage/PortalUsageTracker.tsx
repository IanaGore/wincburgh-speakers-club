'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { isRoleResourceGuidePath, normalizePortalSection } from '@/lib/usage/schema'
import {
  getClientEnvironment,
  recordPortalVisitOncePerSession,
  sendUsageEvents,
} from '@/lib/usage/client'
import type { ClientUsageEventInput } from '@/lib/usage/schema'

export default function PortalUsageTracker() {
  const pathname = usePathname()
  const lastTrackedRef = useRef<string | null>(null)

  useEffect(() => {
    const { surface, os } = getClientEnvironment()
    recordPortalVisitOncePerSession(surface, os)
  }, [])

  useEffect(() => {
    if (lastTrackedRef.current === pathname) return
    lastTrackedRef.current = pathname

    const events: ClientUsageEventInput[] = []
    const section = normalizePortalSection(pathname)
    if (section) {
      events.push({
        scope: 'portal',
        event_type: 'portal_section_view',
        dimension_key: 'section',
        dimension_value: section,
      })
    }
    if (isRoleResourceGuidePath(pathname)) {
      events.push({
        scope: 'portal',
        event_type: 'resource_guide_view',
      })
    }

    if (events.length > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
      void sendUsageEvents(events)
    }
  }, [pathname])

  return null
}
