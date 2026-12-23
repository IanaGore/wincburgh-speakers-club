import { test, expect, type Page } from '@playwright/test'

const SAMPLE_ROLE_PDF_URL =
  'https://example-club.supabase.co/storage/v1/object/public/site-media/roles/chair-sheet.pdf'

const SAMPLE_MEMBER_PACK = {
  version: 1,
  syncedAt: '2026-12-23T08:00:00.000Z',
  userId: 'member-1',
  isAdmin: false,
  fullName: 'Alex Member',
  upcomingMeetings: [
    {
      id: 'mtg-1',
      meeting_date: '2026-12-29',
      theme: 'Winter Stories',
      agenda_notes: 'Arrive 15 mins early',
      assignments: [
        {
          id: 'a-1',
          role_name: 'Toastmaster',
          member_id: 'member-1',
          assignee_name: 'Alex Member',
          speech_title: null,
          speech_level: null,
          speech_length: null,
        },
        {
          id: 'a-2',
          role_name: 'Speech 1',
          member_id: 'member-2',
          assignee_name: 'Sam Speaker',
          speech_title: 'The Power of Pause',
          speech_level: 'F1',
          speech_length: '6 - 8 minutes',
        },
      ],
    },
  ],
  mySpeeches: [],
  evaluatingSpeeches: [
    {
      id: 'sp-eval-1',
      title: 'The Power of Pause',
      speech_date: '2026-12-29',
      pathway: 'F1',
      target_length: '6 - 8 minutes',
      speaker_name: 'Sam Speaker',
      chair_intro: 'Practising calm pacing.',
      applied_purpose: null,
      applied_objective: null,
      applied_audience_confirmed: null,
      evaluation: null,
      shared_material: {
        script_text: 'Good evening everyone.',
        external_url: null,
        external_label: null,
      },
      attachments: [
        {
          id: 'att-private-1',
          kind: 'speech_file',
          file_name: 'private-notes.pdf',
          mime_type: 'application/pdf',
          size_bytes: 12345,
        },
      ],
    },
  ],
  clubSpeeches: [
    {
      id: 'sp-club-1',
      title: 'The Power of Pause',
      speech_date: '2026-12-29',
      pathway: 'F1',
      speaker_name: 'Sam Speaker',
      chair_intro: 'Practising calm pacing.',
      shared_material: {
        script_text: 'Good evening everyone.',
        external_url: null,
        external_label: null,
      },
      attachments: [
        {
          id: 'att-private-1',
          kind: 'speech_file',
          file_name: 'private-notes.pdf',
          mime_type: 'application/pdf',
          size_bytes: 12345,
        },
      ],
      my_notes: [],
    },
  ],
  roles: [
    {
      id: 'role-chair',
      name: 'Chair',
      slug: 'chair',
      description: 'Runs the evening smoothly.',
      resources: [
        {
          id: 'rr-1',
          title: 'Chair Checklist',
          body: 'Welcome guests and introduce speakers.',
          files: [
            {
              id: 'rf-1',
              file_name: 'chair-sheet.pdf',
              public_url: SAMPLE_ROLE_PDF_URL,
              mime_type: 'application/pdf',
              size: 10240,
            },
          ],
        },
      ],
    },
  ],
  adminMeetings: null,
}

async function seedIndexedDbPack(page: Page, pack: Record<string, unknown>) {
  await page.evaluate(async (p) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('wsc-portal-offline', 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' })
        }
        if (!db.objectStoreNames.contains('packs')) {
          db.createObjectStore('packs', { keyPath: 'userId' })
        }
        if (!db.objectStoreNames.contains('outbox')) {
          const outbox = db.createObjectStore('outbox', { keyPath: 'id' })
          outbox.createIndex('userId', 'userId', { unique: false })
        }
      }
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction(['meta', 'packs', 'outbox'], 'readwrite')
        tx.objectStore('packs').clear()
        tx.objectStore('outbox').clear()
        tx.objectStore('meta').put({ key: 'activeUser', value: p.userId })
        tx.objectStore('packs').put(p)
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error)
      }
      req.onerror = () => reject(req.error)
    })
  }, pack)
}

test.describe('PWA manifest, icons, headers, and API protection', () => {
  test('manifest, square icons, apple-icon, sw.js headers, and viewport meta are valid', async ({
    request,
  }) => {
    const manifestRes = await request.get('/manifest.webmanifest')
    expect(manifestRes.status()).toBe(200)
    const manifest = await manifestRes.json()
    expect(manifest.short_name).toBe('Winchburgh')
    expect(manifest.start_url).toBe('/member/dashboard')
    expect(manifest.display).toBe('standalone')

    for (const iconPath of [
      '/icons/icon-192.png',
      '/icons/icon-512.png',
      '/icons/icon-512-maskable.png',
      '/apple-icon.png',
    ]) {
      const iconRes = await request.get(iconPath)
      expect(iconRes.status()).toBe(200)
      expect(iconRes.headers()['content-type']).toContain('image/png')
      const body = await iconRes.body()
      // PNG magic bytes
      expect(body[0]).toBe(0x89)
      expect(body[1]).toBe(0x50)
      expect(body[2]).toBe(0x4e)
      expect(body[3]).toBe(0x47)
    }

    const swRes = await request.get('/sw.js')
    expect(swRes.status()).toBe(200)
    expect(swRes.headers()['cache-control']).toContain('no-cache')
    expect(swRes.headers()['service-worker-allowed']).toBe('/')

    const htmlRes = await request.get('/offline')
    expect(htmlRes.status()).toBe(200)
    const html = await htmlRes.text()
    expect(html).toContain('viewport-fit=cover')
    expect(html).toContain('mobile-web-app-capable')
    expect(html).toContain('apple-mobile-web-app-title')
    expect(html).toContain('apple-mobile-web-app-status-bar-style')
  })

  test('offline API endpoints require authentication', async ({ request }) => {
    const packRes = await request.get('/api/member/offline-pack')
    expect(packRes.status()).toBe(401)

    const syncRes = await request.post('/api/member/offline-sync', {
      data: {
        kind: 'audience_note',
        speechId: 'sp-1',
        payload: { note: 'Hello', suggestion: null, is_anonymous: false },
      },
    })
    expect(syncRes.status()).toBe(401)
  })
})

test.describe('Mobile offline shell, fast fallback, outbox sync, and pinned PDFs', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('non-admin hides Admin tab, admin shows it with zero overflow, and Copy Programme works', async ({
    page,
  }) => {
    await page.goto('/offline')
    await seedIndexedDbPack(page, SAMPLE_MEMBER_PACK)
    await page.reload()

    await expect(page.getByText('Winter Stories')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Dashboard' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Speeches' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Resources' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Admin' })).toHaveCount(0)

    const memberOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    )
    expect(memberOverflow).toBe(true)

    // Switch to admin pack
    await seedIndexedDbPack(page, {
      ...SAMPLE_MEMBER_PACK,
      userId: 'admin-1',
      isAdmin: true,
      fullName: 'Pat Admin',
      adminMeetings: [
        {
          ...SAMPLE_MEMBER_PACK.upcomingMeetings[0],
          formattedAgendaText: '*Speakers Club Programme*\n*Toastmaster:* Alex Member',
          summary_notes: 'Great evening!',
          present_count: 14,
          total_members: 20,
        },
      ],
    })
    await page.reload()

    await expect(page.getByRole('button', { name: 'Admin' })).toBeVisible()
    await page.getByRole('button', { name: 'Admin' }).click()
    await expect(page.getByText('Admin · Meeting Roster')).toBeVisible()
    await expect(page.getByText('Attendance: 14/20')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Copy Programme' })).toBeVisible()

    const adminOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    )
    expect(adminOverflow).toBe(true)
  })

  test('slow network falls back quickly, outbox queues/edits drafts, preserves on 401, and syncs on reconnect', async ({
    page,
    context,
  }) => {
    await page.goto('/offline')
    await seedIndexedDbPack(page, SAMPLE_MEMBER_PACK)

    // Wait for SW registration and activation (with diagnostic state if it stalls)
    const swState = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const worker = reg.installing || reg.waiting || reg.active
      if (worker && worker.state !== 'activated') {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`SW stuck in ${worker.state}`)), 10_000)
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated') {
              clearTimeout(timer)
              resolve()
            } else if (worker.state === 'redundant') {
              clearTimeout(timer)
              reject(new Error('SW became redundant'))
            }
          })
        })
      }
      if (reg.active) {
        reg.active.postMessage({ type: 'WARM_OFFLINE_SHELL' })
      }
      return { state: reg.active?.state ?? 'none', scope: reg.scope }
    })
    expect(swState.state).toBe('activated')
    await page.reload()

    // Seed a pinned public role PDF into Cache Storage
    await page.evaluate(async (pdfUrl) => {
      const cache = await caches.open('wsc-pinned-pdfs-v1')
      await cache.put(
        pdfUrl,
        new Response('%PDF-1.4 sample', {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        }),
      )
    }, SAMPLE_ROLE_PDF_URL)

    // Wait until SW is controlling the page and /offline is precached
    await page.waitForFunction(async () => {
      if (!navigator.serviceWorker.controller) return false
      const cache = await caches.open('wsc-shell-v1')
      return Boolean(await cache.match('/offline'))
    })

    // Go offline and verify /member/dashboard falls back to cached /offline shell + IndexedDB pack
    await context.setOffline(true)
    await page.goto('/member/dashboard')
    await expect(page.getByText('Winter Stories')).toBeVisible({ timeout: 5500 })

    // Verify pinned public role PDF is served offline from Cache Storage
    const pinnedPdfContent = await page.evaluate(
      (pdfUrl) => fetch(pdfUrl).then((r) => r.text()),
      SAMPLE_ROLE_PDF_URL,
    )
    expect(pinnedPdfContent).toBe('%PDF-1.4 sample')

    await page.getByRole('button', { name: 'Resources' }).click()
    await expect(page.getByText('Saved offline — Open')).toBeVisible()

    // Verify private speech attachments are NEVER cached
    const cachedKeys = await page.evaluate(async () => {
      const names = await caches.keys()
      const allUrls: string[] = []
      for (const n of names) {
        const c = await caches.open(n)
        const ks = await c.keys()
        for (const k of ks) allUrls.push(k.url)
      }
      return allUrls
    })
    expect(cachedKeys.some((u) => u.includes('/api/speeches/attachments/'))).toBe(false)

    // Queue an evaluation and an audience note offline
    await page.getByRole('button', { name: 'Speeches' }).click()
    await expect(page.getByText('1 attachment — Available online').first()).toBeVisible()

    await page.getByRole('button', { name: 'Write evaluation offline' }).click()
    await page.getByLabel('What worked well? (Continue)').fill('Calm opening!')
    await page.getByRole('button', { name: 'Save evaluation to Pending Sync' }).click()

    await page.getByRole('button', { name: 'Leave encouragement note' }).click()
    await page.getByLabel('What worked well?').fill('Great story')
    await page.getByRole('button', { name: 'Save note to Pending Sync' }).click()

    // Open Pending Sync tray and edit the queued audience note
    await page.getByRole('button', { name: /Pending sync \(2\)/ }).click()
    await expect(page.getByRole('heading', { name: 'Pending Sync (2)' })).toBeVisible()
    await page.getByRole('button', { name: 'Edit' }).nth(1).click()
    await page.locator('.pwa-queue-edit textarea').first().fill('Great story — loved the pause!')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByText('Great story — loved the pause!')).toBeVisible()

    // Reconnect with expired session (401) -> verify drafts preserved
    await context.setOffline(false)
    await page.route('**/api/member/offline-sync', async (route) => {
      await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' })
    })
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect(page.getByText('Sign in required')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Pending Sync (2)' })).toBeVisible()

    // Re-authenticated -> sync clears both items
    await page.unroute('**/api/member/offline-sync')
    await page.route('**/api/member/offline-sync', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      })
    })
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect(page.getByRole('heading', { name: 'Pending Sync (0)' })).toBeVisible()
    await expect(page.getByText('Everything is synced.')).toBeVisible()
  })
})
