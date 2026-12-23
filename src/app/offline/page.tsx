import type { Metadata } from 'next'
import OfflineShellClient from '@/components/pwa/OfflineShellClient'

export const metadata: Metadata = {
  title: 'Offline Mode — Winchburgh Speakers Club',
  robots: { index: false, follow: false },
}

export default function OfflinePage() {
  return <OfflineShellClient />
}
