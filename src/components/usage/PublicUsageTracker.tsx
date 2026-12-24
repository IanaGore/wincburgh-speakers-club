'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { normalizePublicPathname } from '@/lib/usage/schema'
import {
  getClientEnvironment,
  recordPublicVisitOncePerSession,
  sendUsageEvents,
} from '@/lib/usage/client'

export default function PublicUsageTracker() {
  const pathname = usePathname()
  const lastTrackedRef = useRef<string | null>(null)

  useEffect(() => {
    const page = normalizePublicPathname(pathname)
    if (!page) return
    if (lastTrackedRef.current === pathname) return
    lastTrackedRef.current = pathname

    const { surface, os, referrer } = getClientEnvironment()
    recordPublicVisitOncePerSession(surface, os, referrer)
    void sendUsageEvents([
      {
        scope: 'public',
        event_type: 'public_page_view',
        dimension_key: 'page',
        dimension_value: page,
      },
    ])
  }, [pathname])

  return null
}
