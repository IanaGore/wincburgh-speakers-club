'use client'

import { sendUsageEvents } from '@/lib/usage/client'

export default function ResourcePdfLink({
  href,
  fileName,
}: {
  href: string
  fileName: string
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => {
        void sendUsageEvents([{ scope: 'portal', event_type: 'resource_pdf_open' }])
      }}
    >
      📎 {fileName}
    </a>
  )
}
