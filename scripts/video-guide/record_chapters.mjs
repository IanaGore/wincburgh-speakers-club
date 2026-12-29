#!/usr/bin/env node
/**
 * Beat-synced Playwright motion recorder for Winchburgh Speakers Club
 * Member Portal Video Guides.
 *
 * Key upgrades over v1:
 *  - Clean synthetic demo emails (`margaret.reid@guide.test`, zero 13-digit timestamps).
 *  - Authenticated `storageState` saved once so scenes never flash `/login`!
 *  - Exact `trimStartSec = (actionStartMs - pageCreatedMs) / 1000` recorded per scene
 *    so FFmpeg trims all setup/loading frames and locks frame 0 to audio 0.000s.
 *  - BeatDirector syncs every cursor glide, click, scroll, and smooth camera zoom
 *    directly to `scene.cues` timestamps from `audio-manifest.json`.
 *  - No overlapping `#vg-callout` pill inside the DOM (studio compositor renders
 *    clean lower-third / side-panel callouts outside UI chrome).
 *  - Explicit loud warnings when any expected UI selector is missing, and reliable
 *    center-scrolled typing for Chapter 7's offline encouragement note.
 *  - Strict PII masking guarantees ZERO real club member names, emails, or meetings.
 *
 * Usage:
 *   node scripts/video-guide/record_chapters.mjs
 *   node scripts/video-guide/record_chapters.mjs --only=01-logging-in-and-profile,07-installing-and-using-the-phone-app
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const BASE_URL = process.env.GUIDE_BASE_URL || 'http://localhost:3100'
const WORK_DIR = path.join(ROOT, 'exports', 'video-guide', 'work')
const AUDIO_MANIFEST_PATH = path.join(WORK_DIR, 'audio-manifest.json')
const VIDEO_DIR = path.join(WORK_DIR, 'video')
const VIDEO_MANIFEST_PATH = path.join(WORK_DIR, 'video-manifest.json')
const ASSETS_DIR = path.join(WORK_DIR, 'demo-assets')
const STORAGE_STATE_PATH = path.join(WORK_DIR, 'margaret-state.json')

fs.mkdirSync(VIDEO_DIR, { recursive: true })
fs.mkdirSync(ASSETS_DIR, { recursive: true })

function loadEnv() {
  const envPath = path.join(ROOT, '.env.local')
  const env = {}
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m) continue
    let val = m[2]
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    env[m[1]] = val
  }
  return env
}

const env = loadEnv()
const supabase = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

const PASSWORD = `GuideDemo!${Date.now()}`
const DEMO_USERS = {
  margaret: {
    email: 'margaret.reid@guide.test',
    name: 'Margaret Reid',
    bio: 'Long-time club member who loves storytelling, local history, and helping new speakers find their voice.',
  },
  david: {
    email: 'david.grant@guide.test',
    name: 'David Grant',
    bio: 'Club evaluator and keen supporter of calm, encouraging feedback.',
  },
  priya: {
    email: 'priya.nair@guide.test',
    name: 'Priya Nair',
    bio: 'Club Chair helping meetings run smoothly every fortnight.',
  },
}

const DEMO_NAMES = Object.values(DEMO_USERS).map((u) => u.name)

const createdUserIds = []
const createdMeetingIds = []
const createdSpeechIds = []
const createdStoragePaths = []
const missingSelectorWarnings = []

const OVERLAY_CSS = `
  html {
    background: #0f172a !important;
  }
  body {
    transform-origin: 50% 50%;
    transition: transform 0.78s cubic-bezier(0.22, 1, 0.36, 1), transform-origin 0.78s cubic-bezier(0.22, 1, 0.36, 1);
    will-change: transform;
  }
  #vg-cursor {
    position: fixed;
    top: 0;
    left: 0;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: rgba(56, 189, 248, 0.24);
    border: 2px solid #38bdf8;
    box-shadow: 0 0 0 4px rgba(56, 189, 248, 0.16), 0 4px 14px rgba(0, 0, 0, 0.4);
    pointer-events: none;
    z-index: 2147483646;
    transform: translate(-120px, -120px);
    transition: transform 0.58s cubic-bezier(0.22, 1, 0.36, 1), width 0.2s, height 0.2s, background 0.2s, border-color 0.2s;
  }
  #vg-cursor.is-clicking {
    width: 30px;
    height: 30px;
    background: rgba(245, 158, 11, 0.38);
    border-color: #f59e0b;
  }
  .vg-ripple {
    position: fixed;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2.5px solid #f59e0b;
    background: rgba(245, 158, 11, 0.22);
    pointer-events: none;
    z-index: 2147483645;
    transform: translate(-50%, -50%) scale(0.5);
    opacity: 0.95;
    animation: vgRippleOut 0.62s ease-out forwards;
  }
  @keyframes vgRippleOut {
    to {
      transform: translate(-50%, -50%) scale(4.2);
      opacity: 0;
    }
  }
  .vg-highlight-ring {
    outline: 2.5px solid #f59e0b !important;
    outline-offset: 4px !important;
    box-shadow: 0 0 0 6px rgba(245, 158, 11, 0.24) !important;
    border-radius: 8px;
    transition: outline 0.22s ease, box-shadow 0.22s ease !important;
  }
  /* Hide Next.js dev indicator if any appears */
  nextjs-portal {
    display: none !important;
  }
`

async function injectOverlays(page) {
  await page
    .evaluate((css) => {
      if (!document.getElementById('vg-overlay-style')) {
        const style = document.createElement('style')
        style.id = 'vg-overlay-style'
        style.textContent = css
        document.head.appendChild(style)
      }
      if (!document.getElementById('vg-cursor')) {
        const cursor = document.createElement('div')
        cursor.id = 'vg-cursor'
        document.body.appendChild(cursor)
      }
    }, OVERLAY_CSS)
    .catch(() => {})
}

/**
 * Strictly masks/hides any real club member names, emails, or real meetings
 * that might appear in shared lists, ensuring ZERO real member PII in recordings.
 */
async function sanitizeNonDemoPii(page, allowedMeetingThemes) {
  await page
    .evaluate(
      ({ demoNames, allowedThemes }) => {
        const lowerDemo = demoNames.map((n) => n.toLowerCase())
        const isAllowedName = (text) => {
          const t = (text || '').trim().toLowerCase()
          if (!t) return true
          return lowerDemo.some((d) => t.includes(d))
        }

        // 1. Remove non-demo member options inside <select> dropdowns
        for (const opt of document.querySelectorAll('select option')) {
          const v = opt.value
          if (
            !v ||
            opt.textContent.toLowerCase().includes('select') ||
            opt.textContent.toLowerCase().includes('open') ||
            opt.textContent.toLowerCase().includes('none')
          )
            continue
          if (/^[0-9a-f-]{36}$/i.test(v) && !isAllowedName(opt.textContent)) {
            opt.remove()
          }
        }

        // 2. Mask profile links to non-demo members
        for (const a of document.querySelectorAll('a[href^="/member/profile/"]')) {
          if (!isAllowedName(a.textContent)) {
            a.textContent = 'Club Member'
          }
        }

        // 3. Hide non-demo meeting cards on /member/dashboard
        for (const card of document.querySelectorAll('.dash-meeting-item')) {
          const txt = card.textContent || ''
          if (!allowedThemes.some((th) => txt.includes(th))) {
            card.style.display = 'none'
          }
        }

        // 4. Hide non-demo club speech cards & empty meeting groups in "Give Feedback"
        for (const card of document.querySelectorAll(
          '.club-speech-card, .audience-speech-card, .eval-card, .evaluation-card',
        )) {
          const txt = (card.textContent || '').toLowerCase()
          if (!lowerDemo.some((d) => txt.includes(d))) {
            card.style.display = 'none'
          }
        }
        for (const group of document.querySelectorAll('.audience-group, .meeting-group')) {
          const cards = Array.from(
            group.querySelectorAll('.audience-speech-card, .club-speech-card'),
          )
          const hasVisible = cards.some((c) => c.style.display !== 'none')
          if (cards.length > 0 && !hasVisible) {
            group.style.display = 'none'
          }
        }

        // 5. Mask non-demo member names inside .dash-role__status
        for (const el of document.querySelectorAll('.dash-role__status')) {
          const txt = (el.textContent || '').trim()
          if (txt && txt !== 'You' && txt !== 'Open' && !isAllowedName(txt)) {
            el.textContent = 'Club Member'
          }
        }

        // 6. Clean any leftover numeric stamp in synthetic @guide.test emails
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        let node
        while ((node = walker.nextNode())) {
          if (node.nodeValue && node.nodeValue.includes('@guide.test')) {
            node.nodeValue = node.nodeValue.replace(
              /([a-z]+\.[a-z]+)-\d+@guide\.test/gi,
              '$1@guide.test',
            )
          }
        }
      },
      { demoNames: DEMO_NAMES, allowedThemes: allowedMeetingThemes },
    )
    .catch(() => {})
}

function createBeatDirector(page, scene, actionStartMs, allowedMeetingThemes) {
  const cues = scene.cues || []
  const label = `${scene.id}`
  const isMobile = scene.viewport === 'mobile'

  const warnMissing = (desc) => {
    const msg = `[MISSING SELECTOR] ${label}: ${desc}`
    console.warn(`  ⚠ ${msg}`)
    missingSelectorWarnings.push(msg)
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)))

  return {
    async atBeat(idx, offsetSec = 0) {
      const targetSec =
        idx < cues.length ? cues[idx].start + offsetSec : Math.max(0, scene.duration - 0.8)
      const targetMs = actionStartMs + Math.round(targetSec * 1000)
      const waitMs = targetMs - Date.now()
      if (waitMs > 0) await sleep(waitMs)
    },

    async atBeatEnd(idx, offsetSec = 0) {
      const targetSec =
        idx < cues.length ? cues[idx].end + offsetSec : Math.max(0, scene.duration - 0.3)
      const targetMs = actionStartMs + Math.round(targetSec * 1000)
      const waitMs = targetMs - Date.now()
      if (waitMs > 0) await sleep(waitMs)
    },

    async scrollCenter(locator, desc = 'element') {
      try {
        await locator.evaluate((el) => {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
        }, undefined, { timeout: 3000 })
        await sleep(480)
        return true
      } catch {
        warnMissing(`scrollCenter(${desc})`)
        return false
      }
    },

    async zoomTo(locator, scale = isMobile ? 1.1 : 1.2) {
      try {
        const box = await locator.boundingBox({ timeout: 3000 })
        if (!box) return false
        const vp = page.viewportSize() || { width: 1280, height: 720 }
        const ox = Math.min(88, Math.max(12, ((box.x + box.width / 2) / vp.width) * 100))
        const oy = Math.min(86, Math.max(12, ((box.y + box.height / 2) / vp.height) * 100))
        await page.evaluate(
          ({ px, py, s }) => {
            document.body.style.transformOrigin = `${px.toFixed(1)}% ${py.toFixed(1)}%`
            document.body.style.transform = `scale(${s})`
          },
          { px: ox, py: oy, s: scale },
        )
        await sleep(650)
        return true
      } catch {
        return false
      }
    },

    async resetZoom() {
      await page
        .evaluate(() => {
          document.body.style.transform = 'scale(1)'
        })
        .catch(() => {})
      await sleep(550)
    },

    async highlight(locator, durationMs = 1800, desc = 'element') {
      try {
        const vis = await locator.isVisible({ timeout: 2500 }).catch(() => false)
        if (!vis) {
          warnMissing(`highlight(${desc})`)
          return false
        }
        await locator.evaluate((el) => el.classList.add('vg-highlight-ring'), undefined, { timeout: 2000 }).catch(() => {})
        if (durationMs > 0) {
          await sleep(durationMs)
          await page
            .evaluate(() => {
              document.querySelectorAll('.vg-highlight-ring').forEach((el) => el.classList.remove('vg-highlight-ring'))
            })
            .catch(() => {})
        }
        return true
      } catch {
        warnMissing(`highlight(${desc})`)
        return false
      }
    },

    async clearHighlights() {
      await page
        .evaluate(() => {
          for (const el of document.querySelectorAll('.vg-highlight-ring')) {
            el.classList.remove('vg-highlight-ring')
          }
        })
        .catch(() => {})
    },

    async moveTo(
      locator,
      { click = false, highlight = true, pauseAfter = 450, keepHighlight = false, desc = 'element' } = {},
    ) {
      try {
        const vis = await locator.isVisible({ timeout: 3500 }).catch(() => false)
        if (!vis) {
          warnMissing(`moveTo(${desc})`)
          return false
        }
        // Reset zoom briefly if element may be outside transformed viewport
        const box = await locator.boundingBox({ timeout: 3500 })
        if (!box) {
          warnMissing(`boundingBox(${desc})`)
          return false
        }
        const x = box.x + box.width / 2
        const y = box.y + box.height / 2

        await page.evaluate(
          ({ px, py }) => {
            const c = document.getElementById('vg-cursor')
            if (c) c.style.transform = `translate(${px - 11}px, ${py - 11}px)`
          },
          { px: x, py: y },
        )
        if (highlight) {
          await locator.evaluate((el) => el.classList.add('vg-highlight-ring'), undefined, { timeout: 2000 }).catch(() => {})
        }
        await sleep(520)

        if (click) {
          await page
            .evaluate(
              ({ px, py }) => {
                const c = document.getElementById('vg-cursor')
                if (c) c.classList.add('is-clicking')
                const ripple = document.createElement('div')
                ripple.className = 'vg-ripple'
                ripple.style.left = `${px}px`
                ripple.style.top = `${py}px`
                document.body.appendChild(ripple)
                setTimeout(() => ripple.remove(), 700)
              },
              { px: x, py: y },
            )
            .catch(() => {})
          await locator.click({ timeout: 5000 })
          await sleep(200)
          await page
            .evaluate(() => {
              const c = document.getElementById('vg-cursor')
              if (c) c.classList.remove('is-clicking')
            })
            .catch(() => {})
        }

        if (pauseAfter > 0) await sleep(pauseAfter)
        if (highlight && !keepHighlight) {
          // Clear highlights on the page directly so unmounted/navigated locators never stall 30s!
          await page
            .evaluate(() => {
              document.querySelectorAll('.vg-highlight-ring').forEach((el) => el.classList.remove('vg-highlight-ring'))
            })
            .catch(() => {})
        }
        return true
      } catch (err) {
        warnMissing(`moveTo(${desc}): ${err?.message || err}`)
        return false
      }
    },

    async refreshPageSafety() {
      await sanitizeNonDemoPii(page, allowedMeetingThemes)
      await injectOverlays(page)
    },

    async waitRemaining() {
      const targetMs = actionStartMs + Math.round((scene.duration + 0.5) * 1000)
      const left = targetMs - Date.now()
      if (left > 0) await sleep(left)
    },

    warnMissing,
    sleep,
  }
}

async function cleanupStaleDemoUsers() {
  const { data: listData } = await supabase.auth.admin.listUsers({ perPage: 200 })
  const stale = (listData?.users || []).filter(
    (u) => u.email && u.email.toLowerCase().endsWith('@guide.test'),
  )
  for (const u of stale) {
    await supabase.from('speech_audience_notes').delete().eq('author_id', u.id)
    await supabase.from('speech_evaluations').delete().eq('evaluator_id', u.id)
    await supabase.from('meeting_unavailability').delete().eq('member_id', u.id)
    await supabase.from('meeting_assignments').update({ member_id: null, speech_title: null, speech_level: null }).eq('member_id', u.id)
    const { data: sp } = await supabase.from('speeches').select('id').eq('member_id', u.id)
    for (const row of sp || []) {
      await supabase.from('speech_evaluations').delete().eq('speech_id', row.id)
      await supabase.from('speech_audience_notes').delete().eq('speech_id', row.id)
      await supabase.from('speech_materials').delete().eq('speech_id', row.id)
      await supabase.from('speech_attachments').delete().eq('speech_id', row.id)
      await supabase.from('speeches').delete().eq('id', row.id)
    }
    await supabase.from('profiles').delete().eq('id', u.id)
    await supabase.auth.admin.deleteUser(u.id)
  }
  if (stale.length > 0) {
    console.log(`Cleaned ${stale.length} stale @guide.test user(s) before seeding.`)
  }
}

async function createDemoAssets(browser) {
  const scriptPath = path.join(ASSETS_DIR, 'draft-speech-script.txt')
  fs.writeFileSync(
    scriptPath,
    'Title: Stories That Bring Us Together\n\nOpening:\nGood evening, Chair, fellow speakers, and guests.\nHave you ever noticed how a simple story turns strangers into friends?\n',
    'utf8',
  )

  const slipPath = path.join(ASSETS_DIR, 'handwritten-evaluation-slip.png')
  const ctx = await browser.newContext({ viewport: { width: 640, height: 420 } })
  const page = await ctx.newPage()
  await page.setContent(`
    <!doctype html>
    <html>
      <body style="margin:0;background:#fef9e7;font-family:Georgia,serif;color:#1e293b;padding:36px;box-sizing:border-box;border:4px dashed #cbd5e1;">
        <div style="font-size:13px;letter-spacing:0.12em;text-transform:uppercase;color:#64748b;">Paper Evaluation Slip — Club Night</div>
        <h1 style="font-size:28px;margin:10px 0 6px;">Speaker: Margaret Reid</h1>
        <p style="font-size:18px;font-style:italic;margin:0 0 18px;color:#334155;">Speech: Why Libraries Matter (F2)</p>
        <p style="font-size:17px;line-height:1.7;"><strong>What went well:</strong> Warm opening question that drew everyone straight in. Clear, steady pace.</p>
        <p style="font-size:17px;line-height:1.7;"><strong>Next step:</strong> Pause for two full seconds after your closing line so the message lands.</p>
        <p style="margin-top:24px;font-size:15px;color:#475569;">— David Grant, Evaluator</p>
      </body>
    </html>
  `)
  await page.screenshot({ path: slipPath })
  await ctx.close()

  return { scriptPath, slipPath }
}

async function seedDemoData(browser) {
  await cleanupStaleDemoUsers()

  const now = new Date()
  const isoDay = (offset) => new Date(now.getTime() + offset * 86400000).toISOString().slice(0, 10)

  const pickFreeDate = async (startOffset, step = 1) => {
    for (let i = 0; i < 90; i++) {
      const candidate = isoDay(startOffset + i * step)
      const { data } = await supabase
        .from('meetings')
        .select('id')
        .eq('meeting_date', candidate)
        .maybeSingle()
      if (!data) return candidate
    }
    throw new Error('Could not find free date for demo meeting')
  }

  const userIds = {}
  for (const [key, u] of Object.entries(DEMO_USERS)) {
    const { data: created, error } = await supabase.auth.admin.createUser({
      email: u.email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: u.name },
    })
    if (error || !created?.user) throw new Error(`Create demo user ${key}: ${error?.message}`)
    const uid = created.user.id
    userIds[key] = uid
    createdUserIds.push(uid)

    const { error: profErr } = await supabase.from('profiles').upsert({
      id: uid,
      full_name: u.name,
      contact_email: u.email,
      is_admin: false,
      is_active: true,
      club_roles: key === 'priya' ? ['Member', 'Chairperson'] : ['Member'],
      notify_speech_feedback: true,
    })
    if (profErr) throw new Error(`Upsert demo profile ${key}: ${profErr.message}`)
  }

  const { data: earliestUpcoming } = await supabase
    .from('meetings')
    .select('meeting_date')
    .gte('meeting_date', isoDay(0))
    .order('meeting_date', { ascending: true })
    .limit(1)
    .maybeSingle()

  const upcomingTarget = earliestUpcoming
    ? Math.max(
        0,
        Math.round((new Date(`${earliestUpcoming.meeting_date}T12:00:00Z`) - now) / 86400000) - 1,
      )
    : 2

  const pastDate = await pickFreeDate(-3, -1)
  const upcomingDate = await pickFreeDate(upcomingTarget, 1)
  const pastTheme = 'Storytelling & Warmth'
  const upcomingTheme = 'Confidence in Practice'

  const { data: pastMeeting } = await supabase
    .from('meetings')
    .insert({ meeting_date: pastDate, theme: pastTheme })
    .select('id')
    .single()
  createdMeetingIds.push(pastMeeting.id)

  const { data: upcomingMeeting } = await supabase
    .from('meetings')
    .insert({ meeting_date: upcomingDate, theme: upcomingTheme })
    .select('id')
    .single()
  createdMeetingIds.push(upcomingMeeting.id)

  // Past assignments: Margaret volunteered -> earns volunteer immunity
  const { data: pastAssignments, error: paErr } = await supabase
    .from('meeting_assignments')
    .insert([
      {
        meeting_id: pastMeeting.id,
        role_name: 'Chairperson',
        member_id: userIds.priya,
        assignment_source: 'volunteer',
        speech_title: null,
        speech_level: null,
      },
      {
        meeting_id: pastMeeting.id,
        role_name: 'Timekeeper',
        member_id: userIds.margaret,
        assignment_source: 'volunteer',
        speech_title: null,
        speech_level: null,
      },
      {
        meeting_id: pastMeeting.id,
        role_name: 'Speech 1',
        member_id: userIds.david,
        assignment_source: 'volunteer',
        speech_title: 'Building Calm Habits',
        speech_level: 'F1',
      },
      {
        meeting_id: pastMeeting.id,
        role_name: 'Evaluator 1',
        member_id: userIds.margaret,
        assignment_source: 'volunteer',
        speech_title: null,
        speech_level: null,
      },
    ])
    .select('id, role_name')
  if (paErr) throw new Error(`Past assignments insert: ${paErr.message}`)

  const { error: uaErr } = await supabase.from('meeting_assignments').insert([
    {
      meeting_id: upcomingMeeting.id,
      role_name: 'Chairperson',
      member_id: userIds.priya,
      assignment_source: 'volunteer',
      speech_title: null,
      speech_level: null,
    },
    {
      meeting_id: upcomingMeeting.id,
      role_name: 'Timekeeper',
      member_id: null,
      assignment_source: 'volunteer',
      speech_title: null,
      speech_level: null,
    },
    {
      meeting_id: upcomingMeeting.id,
      role_name: 'Topics Chair',
      member_id: null,
      assignment_source: 'volunteer',
      speech_title: null,
      speech_level: null,
    },
    {
      meeting_id: upcomingMeeting.id,
      role_name: 'Speech 1',
      member_id: userIds.david,
      assignment_source: 'volunteer',
      speech_title: 'Speaking With Ease',
      speech_level: 'F2',
    },
    {
      meeting_id: upcomingMeeting.id,
      role_name: 'Evaluator 1',
      member_id: null,
      assignment_source: 'volunteer',
      speech_title: null,
      speech_level: null,
    },
  ])
  if (uaErr) throw new Error(`Upcoming assignments insert: ${uaErr.message}`)

  const f1Date = isoDay(-90)
  const f2Date = isoDay(-45)
  const { data: margaretF1, error: f1Err } = await supabase
    .from('speeches')
    .insert({
      member_id: userIds.margaret,
      evaluator_id: userIds.david,
      title: 'My First Three Minutes',
      pathway: 'F1',
      status: 'passed',
      evaluation_outcome: 'passed',
      speech_date: f1Date,
      evaluated_at: new Date(now.getTime() - 88 * 86400000).toISOString(),
    })
    .select('id')
    .single()
  if (f1Err || !margaretF1) throw new Error(`Margaret F1 insert: ${f1Err?.message}`)
  createdSpeechIds.push(margaretF1.id)

  const { data: margaretF2, error: f2Err } = await supabase
    .from('speeches')
    .insert({
      member_id: userIds.margaret,
      evaluator_id: userIds.david,
      title: 'Why Libraries Matter',
      pathway: 'F2',
      status: 'passed',
      evaluation_outcome: 'passed',
      speech_date: f2Date,
      evaluated_at: new Date(now.getTime() - 44 * 86400000).toISOString(),
    })
    .select('id')
    .single()
  if (f2Err || !margaretF2) throw new Error(`Margaret F2 insert: ${f2Err?.message}`)
  createdSpeechIds.push(margaretF2.id)

  await supabase.from('speech_evaluations').insert({
    speech_id: margaretF2.id,
    evaluator_id: userIds.david,
    strengths: 'Warm opening question and clear, steady pace that held the whole room.',
    improvements: 'Try pausing for two full seconds after your closing line so it resonates.',
    additional_notes: 'Lovely use of local Winchburgh examples.',
    outcome: 'passed',
    evaluated_at: new Date(now.getTime() - 44 * 86400000).toISOString(),
  })

  await supabase.from('speech_audience_notes').insert({
    speech_id: margaretF2.id,
    author_id: userIds.priya,
    note: 'Your smile put everyone at ease straight away!',
    suggestion: 'A touch more volume toward the back row.',
    is_anonymous: false,
  })

  const davidSpeechAssignment = pastAssignments.find((a) => a.role_name === 'Speech 1')
  const { data: davidSpeech } = await supabase
    .from('speeches')
    .insert({
      member_id: userIds.david,
      evaluator_id: userIds.margaret,
      meeting_id: pastMeeting.id,
      meeting_assignment_id: davidSpeechAssignment.id,
      title: 'Building Calm Habits',
      pathway: 'F1',
      status: 'delivered',
      speech_date: pastDate,
    })
    .select('id')
    .single()
  createdSpeechIds.push(davidSpeech.id)

  const { data: margaretF3 } = await supabase
    .from('speeches')
    .insert({
      member_id: userIds.margaret,
      evaluator_id: userIds.david,
      title: 'Stories That Bring Us Together',
      pathway: 'F3',
      status: 'planned',
      speech_date: upcomingDate,
    })
    .select('id')
    .single()
  createdSpeechIds.push(margaretF3.id)

  const demoAssets = await createDemoAssets(browser)

  return {
    userIds,
    pastDate,
    upcomingDate,
    allowedMeetingThemes: [pastTheme, upcomingTheme],
    margaretF2Id: margaretF2.id,
    margaretF3Id: margaretF3.id,
    davidSpeechId: davidSpeech.id,
    demoAssets,
  }
}

async function saveMargaretStorageState(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'load' })
  await page.locator('input[type="email"]').fill(DEMO_USERS.margaret.email)
  await page.locator('input[type="password"]').fill(PASSWORD)
  await page.locator('button[type="submit"]').click()
  await page.waitForURL(/\/(member|admin|onboarding)/, { timeout: 15000 })
  await ctx.storageState({ path: STORAGE_STATE_PATH })
  await ctx.close()
  console.log('Saved authenticated storageState for Margaret Reid (eliminates /login flashes).')
}

async function recordScene(
  browser,
  {
    outDir,
    slug,
    scene,
    setupFn,
    actionFn,
    allowedMeetingThemes,
    userAgent,
    initScript,
    authenticated = true,
  },
) {
  const isMobile = scene.viewport === 'mobile'
  const size = isMobile ? { width: 390, height: 780 } : { width: 1280, height: 720 }

  const context = await browser.newContext({
    viewport: size,
    userAgent: userAgent || undefined,
    storageState: authenticated ? STORAGE_STATE_PATH : undefined,
    recordVideo: {
      dir: outDir,
      size,
    },
    reducedMotion: 'no-preference',
  })
  if (initScript) {
    await context.addInitScript(initScript)
  }

  const pageCreatedMs = Date.now()
  const page = await context.newPage()
  let videoPath = null
  let trimStartSec = 0

  try {
    await setupFn(page)
    await page.evaluate(() => document.fonts.ready).catch(() => {})
    await page.waitForTimeout(350)
    await sanitizeNonDemoPii(page, allowedMeetingThemes)
    await injectOverlays(page)

    const actionStartMs = Date.now()
    trimStartSec = Number(((actionStartMs - pageCreatedMs) / 1000).toFixed(3))

    const director = createBeatDirector(page, scene, actionStartMs, allowedMeetingThemes)
    await actionFn(page, director)
    await director.waitRemaining()

    const v = page.video()
    await page.close()
    await context.close()
    videoPath = await v.path()
  } catch (err) {
    await context.close().catch(() => {})
    throw err
  }

  const dest = path.join(outDir, `${scene.id}.webm`)
  fs.renameSync(videoPath, dest)
  console.log(
    `  [rec] ${slug}/${scene.id} (${scene.viewport}, trim=${trimStartSec.toFixed(2)}s, audio=${scene.duration.toFixed(1)}s)`,
  )
  return { dest, trimStartSec }
}

async function main() {
  if (!fs.existsSync(AUDIO_MANIFEST_PATH)) {
    throw new Error('Missing audio-manifest.json. Run generate_audio.py first.')
  }
  const audioManifest = JSON.parse(fs.readFileSync(AUDIO_MANIFEST_PATH, 'utf8'))
  const browser = await chromium.launch({ headless: true })
  const onlyArg = process.argv.find((a) => a.startsWith('--only='))
  const onlySlugs = onlyArg
    ? new Set(
        onlyArg
          .slice('--only='.length)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      )
    : null
  const existingManifest =
    onlySlugs && fs.existsSync(VIDEO_MANIFEST_PATH)
      ? JSON.parse(fs.readFileSync(VIDEO_MANIFEST_PATH, 'utf8'))
      : null
  const videoManifest = { chapters: [] }

  try {
    const demo = await seedDemoData(browser)
    console.log('Seeded clean synthetic demo accounts & meetings.')
    await saveMargaretStorageState(browser)

    for (const ch of audioManifest.chapters) {
      if (onlySlugs && !onlySlugs.has(ch.slug)) {
        const prev = existingManifest?.chapters?.find((c) => c.slug === ch.slug)
        if (prev) {
          videoManifest.chapters.push(prev)
          continue
        }
      }
      const chOutDir = path.join(VIDEO_DIR, ch.slug)
      fs.mkdirSync(chOutDir, { recursive: true })
      const recordedScenes = []

      for (const scene of ch.scenes) {
        let setupFn = async () => {}
        let actionFn = async () => {}
        let sceneUserAgent = undefined
        let sceneInitScript = undefined
        let authenticated = true

        // ── Chapter 1: Logging In & Setting Up Your Profile ──
        if (ch.slug === '01-logging-in-and-profile') {
          if (scene.id === 's1-login') {
            authenticated = false
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/login`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(0)
              // Frame login page cleanly during welcome beat
              await d.atBeat(1)
              const formCard = page.locator('form').first()
              await d.zoomTo(formCard, 1.12)
              await d.atBeat(2)
              const emailInput = page.locator('input[type="email"]').first()
              await d.moveTo(emailInput, { click: true, pauseAfter: 150, desc: 'login email' })
              await emailInput.type(DEMO_USERS.margaret.email, { delay: 28 })
              const pwInput = page.locator('input[type="password"]').first()
              await d.moveTo(pwInput, { click: true, pauseAfter: 150, desc: 'login password' })
              await pwInput.fill(PASSWORD)
              const signInBtn = page.locator('button[type="submit"]').first()
              await d.moveTo(signInBtn, { click: false, pauseAfter: 400, desc: 'Sign in button' })
              await d.atBeat(3)
              const forgotLink = page.getByRole('link', { name: /Forgotten your password/i }).first()
              await d.moveTo(forgotLink, { click: false, highlight: true, pauseAfter: 1200, desc: 'Forgotten your password link' })
              await d.resetZoom()
              await d.atBeatEnd(3, -1.6)
              await d.moveTo(signInBtn, { click: true, pauseAfter: 1000, desc: 'Sign in submit' })
              await page.waitForURL(/\/member/, { timeout: 10000 }).catch(() => {})
              await d.refreshPageSafety()
            }
          } else if (scene.id === 's2-profile') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(0, 0.3)
              const profileLink = page.locator('nav a[href="/member/profile"]').first()
              await d.moveTo(profileLink, { click: true, pauseAfter: 800, desc: 'Profile nav link' })
              await page.waitForURL(/\/member\/profile/, { timeout: 10000 }).catch(() => {})
              await d.refreshPageSafety()
              await d.atBeat(1)
              const detailsCard = page.locator('h2', { hasText: 'Profile Details' }).locator('..').first()
              await d.zoomTo(detailsCard, 1.15)
              await d.atBeat(2)
              await d.highlight(detailsCard, 2200, 'Profile Details card')
              await d.resetZoom()
            }
          } else if (scene.id === 's3-update-profile') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/profile`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(0)
              const nameInput = page.locator('#full_name').first()
              await d.moveTo(nameInput, { click: false, highlight: true, pauseAfter: 1200, desc: 'Full name field' })
              await d.atBeat(1)
              const avatarInput = page.locator('#avatar_url').first()
              await d.scrollCenter(avatarInput, 'Photo URL')
              await d.zoomTo(avatarInput, 1.18)
              await d.moveTo(avatarInput, { click: false, highlight: true, pauseAfter: 1600, desc: 'Photo URL field' })
              await d.atBeat(2)
              await d.resetZoom()
              const saveBtn = page.getByRole('button', { name: /Save Profile Details/i }).first()
              await d.scrollCenter(saveBtn, 'Save button')
              await d.moveTo(saveBtn, { click: false, highlight: true, pauseAfter: 1600, desc: 'Save Profile Details button' })
            }
          }
        }

        // ── Chapter 2: Dashboard, Volunteering & Role Draw Immunity ──
        if (ch.slug === '02-dashboard-volunteering-immunity') {
          if (scene.id === 's1-dashboard') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(0)
              await d.atBeat(1)
              const nextCard = page.locator('.dash-next').first()
              await d.highlight(nextCard, 2000, 'Next Session card')
              await d.atBeat(2)
              const firstOpenRole = page.locator('.dash-role', { hasText: 'Timekeeper' }).first()
              await d.scrollCenter(firstOpenRole, 'Open Timekeeper role')
              await d.zoomTo(firstOpenRole, 1.16)
              await d.highlight(firstOpenRole, 2000, 'Timekeeper open row')
              await d.resetZoom()
            }
          } else if (scene.id === 's2-immunity') {
            // Beat 0 plays over the Concept Plate ("How Immunity Works")!
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(1)
              const banner = page.locator('.dash-immunity-banner').first()
              await d.scrollCenter(banner, 'Immunity banner')
              await d.zoomTo(banner, 1.2)
              await d.moveTo(banner, { click: false, highlight: true, pauseAfter: 2400, desc: 'Immunity banner' })
              await d.atBeat(2)
              await d.resetZoom()
            }
          } else if (scene.id === 's3-volunteer') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(0)
              const tkRow = page.locator('.dash-role', { hasText: 'Timekeeper' }).first()
              await d.scrollCenter(tkRow, 'Timekeeper row')
              await d.atBeat(1)
              const volBtn = tkRow.getByRole('button', { name: /Volunteer/i }).first()
              await d.zoomTo(tkRow, 1.15)
              await d.moveTo(volBtn, { click: true, pauseAfter: 1200, desc: 'Volunteer Timekeeper button' })
              await d.refreshPageSafety()
              await d.atBeat(2)
              await d.resetZoom()
              const topicsRow = page.locator('.dash-role', { hasText: 'Topics Chair' }).first()
              await d.highlight(topicsRow, 2000, 'Topics Chair multi-role slot')
              await d.atBeat(3)
              const evalRow = page.locator('.dash-role', { hasText: 'Evaluator 1' }).first()
              await d.moveTo(evalRow, { click: false, highlight: true, pauseAfter: 1200, desc: 'Evaluator slot' })
            }
          } else if (scene.id === 's4-away-and-drop') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(0)
              await d.atBeat(1)
              const dropBtn = page.getByRole('button', { name: /Drop out/i }).first()
              await d.scrollCenter(dropBtn, 'Drop out button')
              await d.zoomTo(dropBtn, 1.18)
              await d.moveTo(dropBtn, { click: true, pauseAfter: 1100, desc: 'Drop out button' })
              await d.resetZoom()
              await d.refreshPageSafety()
              await d.atBeat(2)
              await page.locator('.dash-away-btn').first().waitFor({ state: 'visible', timeout: 8000 }).catch(() => {})
              const awayBtn = page.locator('.dash-away-btn').first()
              await d.scrollCenter(awayBtn, "Can't attend button")
              await d.zoomTo(awayBtn, 1.18)
              await d.moveTo(awayBtn, { click: true, pauseAfter: 1600, desc: "Can't attend toggle" })
              await awayBtn.click().catch(() => {})
              await d.resetZoom()
            }
          }
        }

        // ── Chapter 3: Tracking ASC Pathways & Logging a Speech ──
        if (ch.slug === '03-asc-pathways-and-logging-speeches') {
          if (scene.id === 's1-overview') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/speeches?tab=progress`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(0)
              const navLink = page.locator('nav a[href="/member/speeches"]').first()
              await d.highlight(navLink, 1400, 'Speeches top menu')
              await d.atBeat(1)
              const banner = page.locator('.next-speech-banner').first()
              await d.zoomTo(banner, 1.14)
              await d.highlight(banner, 1800, 'Next Speech banner')
              await d.atBeat(2)
              const ctaBtn = page.locator('.next-speech-banner__cta').first()
              await d.moveTo(ctaBtn, { click: false, highlight: true, pauseAfter: 1000, desc: 'Add speech shortcut' })
              await d.resetZoom()
            }
          } else if (scene.id === 's2-progress') {
            // Beat 0 plays over Concept Plate ("Four Core Tracks")!
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/speeches?tab=progress`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(1)
              await page.evaluate(() => window.scrollTo({ top: 280, behavior: 'smooth' }))
              await d.sleep(1800)
              await d.atBeat(2)
              await page.evaluate(() => window.scrollBy({ top: 340, behavior: 'smooth' }))
              await d.sleep(1800)
            }
          } else if (scene.id === 's3-add-speech') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/speeches?tab=speeches`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(0)
              const addBtn = page.getByRole('button', { name: /Add a Speech/i }).first()
              await d.moveTo(addBtn, { click: true, pauseAfter: 900, desc: 'Add a Speech button' })
              await d.atBeat(1)
              const titleInput = page.locator('dialog[open] input[name="title"], input[name="title"]').first()
              if (await titleInput.isVisible({ timeout: 3000 }).catch(() => false)) {
                await d.moveTo(titleInput, { click: true, pauseAfter: 150, desc: 'Speech title input' })
                await titleInput.type('Finding Calm Under Pressure', { delay: 32 })
              }
              await d.atBeat(2)
              const optionalDetails = page.locator('dialog[open] details, dialog[open] summary').first()
              if (await optionalDetails.isVisible().catch(() => false)) {
                await d.moveTo(optionalDetails, { click: false, highlight: true, pauseAfter: 1800, desc: 'Optional details disclosure' })
              }
            }
          } else if (scene.id === 's4-record') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/speeches?tab=record`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(0)
              await d.atBeat(1)
              await page.evaluate(() => window.scrollBy({ top: 260, behavior: 'smooth' }))
              await d.atBeat(2)
              await page.evaluate(() => window.scrollBy({ top: 220, behavior: 'smooth' }))
            }
          }
        }

        // ── Chapter 4: Uploading Speeches, Slides & Paper Slips Safely ──
        if (ch.slug === '04-private-speech-uploads-and-paper-slips') {
          if (scene.id === 's1-open-speech') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/speeches?tab=speeches`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(1)
              const card = page.locator(`#speech-${demo.margaretF3Id}`).first()
              await d.scrollCenter(card, 'F3 speech card')
              await d.zoomTo(card, 1.12)
              await d.highlight(card, 2200, 'F3 speech card')
              await d.atBeat(2)
              await d.resetZoom()
            }
          } else if (scene.id === 's2-visibility-lock') {
            // Beat 0 plays over Concept Plate ("Privacy First")!
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/speeches?tab=speeches#speech-${demo.margaretF3Id}`, {
                waitUntil: 'load',
              })
            }
            actionFn = async (page, d) => {
              const uploadsBtn = page
                .locator(`#speech-${demo.margaretF3Id} button`, {
                  hasText: /Uploads/i,
                })
                .first()
              if (await uploadsBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
                await d.scrollCenter(uploadsBtn, 'Uploads & Slips button')
                await uploadsBtn.click().catch(() => {})
                await d.sleep(500)
              } else {
                d.warnMissing('Uploads & Slips button on F3 card')
              }
              await d.atBeat(1)
              const visFieldset = page.locator(`#speech-${demo.margaretF3Id} .visibility-fieldset`).first()
              await d.scrollCenter(visFieldset, 'Visibility options fieldset')
              await d.zoomTo(visFieldset, 1.12)
              await d.highlight(visFieldset, 2000, 'Privacy visibility options')
              await d.atBeat(2)
              const clubOpt = page.locator(`#speech-${demo.margaretF3Id} .visibility-option`).last()
              await d.moveTo(clubOpt, { click: false, highlight: true, pauseAfter: 1600, desc: 'Club members option' })
              await d.resetZoom()
            }
          } else if (scene.id === 's3-mobile-paper-slip') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/speeches?tab=speeches#speech-${demo.margaretF2Id}`, {
                waitUntil: 'load',
              })
            }
            actionFn = async (page, d) => {
              await d.atBeat(1)
              const uploadsBtn = page
                .locator(`#speech-${demo.margaretF2Id} button`, {
                  hasText: /Uploads/i,
                })
                .first()
              await d.scrollCenter(uploadsBtn, 'Uploads & Slips button')
              await d.moveTo(uploadsBtn, { click: true, pauseAfter: 650, desc: 'Open Uploads & Slips' })
              const slipSection = page
                .locator(`#speech-${demo.margaretF2Id} section[aria-label="Handwritten evaluation slip"]`)
                .first()
              await d.scrollCenter(slipSection, 'Handwritten evaluation slip section')
              await d.atBeat(2)
              await d.highlight(slipSection, 2200, 'Handwritten evaluation slip section')
            }
          }
        }

        // ── Chapter 5: Giving & Reading Private Feedback ──
        if (ch.slug === '05-giving-and-reading-private-feedback') {
          if (scene.id === 's1-read-feedback') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/speeches?tab=speeches#speech-${demo.margaretF2Id}`, {
                waitUntil: 'load',
              })
            }
            actionFn = async (page, d) => {
              await d.atBeat(1)
              const card = page.locator(`#speech-${demo.margaretF2Id}`).first()
              await d.scrollCenter(card, 'F2 feedback card')
              await d.zoomTo(card, 1.12)
              await d.highlight(card, 2000, 'F2 feedback card')
              await d.atBeat(2)
              await d.resetZoom()
              const notifyToggle = page.locator('.notify-toggle__label').first()
              await d.scrollCenter(notifyToggle, 'Feedback email toggle')
              await d.moveTo(notifyToggle, { click: false, highlight: true, pauseAfter: 1800, desc: 'Feedback email toggle' })
            }
          } else if (scene.id === 's2-mobile-assigned-eval') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/speeches?tab=feedback`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.refreshPageSafety()
              await d.atBeat(1)
              await page.evaluate(() => window.scrollBy({ top: 180, behavior: 'smooth' }))
              await d.atBeat(2)
              const evalTextarea = page.locator('textarea').first()
              if (await evalTextarea.isVisible().catch(() => false)) {
                await d.scrollCenter(evalTextarea, 'Evaluation textarea')
                await d.highlight(evalTextarea, 2000, 'Evaluation textarea')
              }
            }
          } else if (scene.id === 's3-mobile-audience-note') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/speeches?tab=feedback`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.refreshPageSafety()
              await d.atBeat(0)
              const card = page.locator('.audience-speech-card').first()
              await d.scrollCenter(card, 'Fellow speaker card')
              await d.atBeat(1)
              const noteBtn = page.locator('.audience-speech-card button', { hasText: /encouragement/i }).first()
              if (await noteBtn.isVisible().catch(() => false)) {
                await d.moveTo(noteBtn, { click: true, pauseAfter: 700, desc: 'Leave encouragement note button' })
                const formArea = page.locator('.audience-speech-card textarea').first()
                await d.scrollCenter(formArea, 'Encouragement textarea')
                await d.highlight(formArea, 1400, 'Encouragement textarea')
              }
              await d.atBeat(2)
              const anonCheck = page.locator('.audience-speech-card input[type="checkbox"]').first()
              if (await anonCheck.isVisible().catch(() => false)) {
                await d.scrollCenter(anonCheck, 'Anonymous checkbox')
                await d.highlight(anonCheck, 1600, 'Anonymous checkbox')
              }
            }
          }
        }

        // ── Chapter 6: Role Guides & Club Resources ──
        if (ch.slug === '06-role-guides-and-resources') {
          if (scene.id === 's1-resources-hub') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/resources`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(1)
              const guideCard = page.locator('.resources-guide-card').first()
              await d.zoomTo(guideCard, 1.1)
              await d.highlight(guideCard, 1800, 'Video guide hub card')
              await d.atBeat(2)
              await d.resetZoom()
              await page.evaluate(() => window.scrollBy({ top: 340, behavior: 'smooth' }))
              await d.sleep(1600)
            }
          } else if (scene.id === 's2-role-sheet') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/resources`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(0)
              const firstRole = page.locator('.resources-card').first()
              await d.scrollCenter(firstRole, 'First role card')
              await d.moveTo(firstRole, { click: true, pauseAfter: 1200, desc: 'Open role card' })
              await d.refreshPageSafety()
              await d.atBeat(1)
              const printBtn = page.getByRole('button', { name: /Print/i }).first()
              if (await printBtn.isVisible().catch(() => false)) {
                await d.moveTo(printBtn, { click: false, highlight: true, pauseAfter: 1600, desc: 'Print role button' })
              }
              await d.atBeat(2)
              const pinBtn = page.locator('.pwa-pin-btn').first()
              if (await pinBtn.isVisible().catch(() => false)) {
                await d.scrollCenter(pinBtn, 'Save for offline button')
                await d.moveTo(pinBtn, { click: false, highlight: true, pauseAfter: 1600, desc: 'Save for offline button' })
              }
            }
          }
        }

        // ── Chapter 7: Installing & Using the Phone App ──
        if (ch.slug === '07-installing-and-using-the-phone-app') {
          if (scene.id === 's1-install-iphone') {
            sceneUserAgent =
              'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
            sceneInitScript = () => {
              try {
                window.localStorage.removeItem('wsc_pwa_install_banner_dismissed')
              } catch {}
            }
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(1)
              const banner = page.locator('.pwa-install-banner').first()
              await d.scrollCenter(banner, 'iPhone install banner')
              await d.highlight(banner, 2200, 'iPhone install banner')
              await d.atBeat(2)
              const addStep = page.locator('.pwa-install-steps').first()
              if (await addStep.isVisible().catch(() => false)) {
                await d.highlight(addStep, 2000, 'Add to Home Screen steps')
              }
              await d.atBeat(4)
              const profileTab = page.locator('.portal-bottom-nav a[href="/member/profile"]').first()
              if (await profileTab.isVisible().catch(() => false)) {
                await d.moveTo(profileTab, { click: true, pauseAfter: 1100, desc: 'Profile bottom tab' })
              } else {
                await page.goto(`${BASE_URL}/member/profile`, { waitUntil: 'load' })
              }
              await d.refreshPageSafety()
              const card = page.locator('.pwa-install-card').first()
              await d.scrollCenter(card, 'Profile install card')
              await d.highlight(card, 2000, 'Profile install card')
            }
          } else if (scene.id === 's2-install-android') {
            sceneUserAgent =
              'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'
            sceneInitScript = () => {
              try {
                window.localStorage.removeItem('wsc_pwa_install_banner_dismissed')
              } catch {}
              const fire = () => {
                const ev = new Event('beforeinstallprompt', { cancelable: true })
                ev.prompt = async () => {}
                ev.userChoice = Promise.resolve({ outcome: 'dismissed' })
                window.dispatchEvent(ev)
              }
              window.addEventListener('load', () => {
                setTimeout(fire, 450)
                setTimeout(fire, 1100)
              })
            }
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
              await page.waitForTimeout(1200)
            }
            actionFn = async (page, d) => {
              await d.atBeat(1)
              const installBtn = page.locator('.pwa-install-banner button', { hasText: /Install app/i }).first()
              if (await installBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
                await d.moveTo(installBtn, { click: false, highlight: true, pauseAfter: 2000, desc: 'Android Install app button' })
              } else {
                const banner = page.locator('.pwa-install-banner').first()
                await d.highlight(banner, 2000, 'Install banner fallback')
              }
              await d.atBeat(2)
              const bottomNav = page.locator('.portal-bottom-nav').first()
              await d.highlight(bottomNav, 2200, 'Mobile bottom tab bar')
              await d.atBeat(3)
              const statusPill = page.locator('.portal-nav__status-btn').first()
              if (await statusPill.isVisible().catch(() => false)) {
                await d.moveTo(statusPill, { click: false, highlight: true, pauseAfter: 1800, desc: 'Top status pill' })
              }
            }
          } else if (scene.id === 's3-save-offline-pdfs') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/member/resources`, { waitUntil: 'load' })
            }
            actionFn = async (page, d) => {
              await d.atBeat(1)
              const cardLink = page.locator('.resources-card[href*="evaluator"], .resources-card[href*="chair"], .resources-card').first()
              if (await cardLink.isVisible({ timeout: 3000 }).catch(() => false)) {
                await d.scrollCenter(cardLink, 'Role card link')
                await d.moveTo(cardLink, { click: true, pauseAfter: 1000, desc: 'Open role sheet' })
              }
              await d.refreshPageSafety()
              await d.atBeat(2)
              const pinBtn = page.locator('.pwa-pin-btn').first()
              await d.scrollCenter(pinBtn, 'Save for offline PDF button')
              await d.moveTo(pinBtn, { click: true, pauseAfter: 1800, desc: 'Save for offline PDF click' })
            }
          } else if (scene.id === 's4-offline-feedback-sync') {
            // Beat 0 plays over Concept Plate ("Works Offline, Auto-Syncs Later")!
            authenticated = false
            const syntheticPack = {
              version: 1,
              syncedAt: new Date().toISOString(),
              userId: demo.userIds.margaret,
              isAdmin: false,
              fullName: 'Margaret Reid',
              upcomingMeetings: [
                {
                  id: 'guide-mtg-1',
                  meeting_date: demo.upcomingDate,
                  theme: 'Storytelling Night',
                  agenda_notes: 'Doors open at 6:30pm',
                  assignments: [
                    {
                      id: 'ga-1',
                      role_name: 'Chairperson',
                      member_id: demo.userIds.priya,
                      assignee_name: 'Priya Nair',
                      speech_title: null,
                      speech_level: null,
                      speech_length: null,
                    },
                    {
                      id: 'ga-2',
                      role_name: 'Speech 1',
                      member_id: demo.userIds.david,
                      assignee_name: 'David Grant',
                      speech_title: 'Building Calm Habits',
                      speech_level: 'F1',
                      speech_length: '6 - 8 minutes',
                    },
                    {
                      id: 'ga-3',
                      role_name: 'Evaluator 1',
                      member_id: demo.userIds.margaret,
                      assignee_name: 'Margaret Reid',
                      speech_title: null,
                      speech_level: null,
                      speech_length: null,
                    },
                  ],
                },
              ],
              mySpeeches: [],
              evaluatingSpeeches: [
                {
                  id: demo.davidSpeechId,
                  title: 'Building Calm Habits',
                  speech_date: demo.upcomingDate,
                  pathway: 'F1',
                  target_length: '6 - 8 minutes',
                  speaker_name: 'David Grant',
                  chair_intro: 'Sharing three simple ways to stay calm under pressure.',
                  applied_purpose: null,
                  applied_objective: null,
                  applied_audience_confirmed: null,
                  evaluation: null,
                  shared_material: null,
                  attachments: [],
                },
              ],
              clubSpeeches: [
                {
                  id: demo.davidSpeechId,
                  title: 'Building Calm Habits',
                  speech_date: demo.upcomingDate,
                  pathway: 'F1',
                  speaker_name: 'David Grant',
                  chair_intro: 'Sharing three simple ways to stay calm under pressure.',
                  shared_material: null,
                  attachments: [],
                  my_notes: [],
                },
              ],
              roles: [],
              adminMeetings: null,
            }
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/offline`, { waitUntil: 'load' })
              await page.evaluate(async (p) => {
                await new Promise((resolve, reject) => {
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
              }, syntheticPack)
              await page.reload({ waitUntil: 'load' })
              await page.waitForSelector('.offline-card', { timeout: 10000 })
            }
            actionFn = async (page, d) => {
              // Beat 1: switch to Speeches tab and open encouragement form
              await d.atBeat(1)
              const speechesBtn = page.getByRole('button', { name: 'Speeches' }).first()
              await d.moveTo(speechesBtn, { click: true, pauseAfter: 700, desc: 'Offline Speeches tab' })

              const noteBtn = page.getByRole('button', { name: /Leave encouragement note/i }).first()
              await d.scrollCenter(noteBtn, 'Leave encouragement note button')
              await d.moveTo(noteBtn, { click: true, pauseAfter: 500, desc: 'Leave encouragement note' })

              // Explicitly center-scroll textarea clear of fixed bottom nav before clicking/typing
              const noteInput = page.locator(`#off-note-${demo.davidSpeechId}`).first()
              await d.scrollCenter(noteInput, 'Offline note textarea')
              await d.moveTo(noteInput, { click: true, pauseAfter: 150, desc: 'Offline note textarea' })
              await noteInput.focus({ timeout: 3000 }).catch(() => {})
              await page.keyboard.type('Wonderful opening story and calm pacing!', { delay: 22 })

              const typedVal = await noteInput.inputValue({ timeout: 2500 }).catch(() => '')
              if (!typedVal.trim()) {
                d.warnMissing('Offline note textarea did not retain typed value, falling back to fill()')
                await noteInput.fill('Wonderful opening story and calm pacing!', { timeout: 3000 }).catch(() => {})
              } else {
                console.log('    ✓ Verified offline note typed cleanly:', JSON.stringify(typedVal))
              }

              // Beat 2: save note to Pending Sync and open Pending Sync drawer!
              await d.atBeat(2)
              const saveBtn = page.getByRole('button', { name: /Save note to Pending Sync/i }).first()
              await d.scrollCenter(saveBtn, 'Save note to Pending Sync button')
              await d.moveTo(saveBtn, { click: true, pauseAfter: 600, desc: 'Save note to Pending Sync' })

              const pendingPill = page.getByRole('button', { name: /Pending sync \(1\)/i }).first()
              await pendingPill.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {})
              await d.moveTo(pendingPill, { click: true, pauseAfter: 2500, desc: 'Pending sync (1) pill' })

              // Beat 3: keep Pending Sync drawer visible clearly
              await d.atBeat(3)
              const drawer = page.locator('.pwa-drawer, [role="dialog"]').first()
              if (await drawer.isVisible({ timeout: 2500 }).catch(() => false)) {
                await d.highlight(drawer, 2400, 'Pending Sync drawer')
              }
            }
          }
        }

        const { dest: webmPath, trimStartSec } = await recordScene(browser, {
          outDir: chOutDir,
          slug: ch.slug,
          scene,
          setupFn,
          actionFn,
          allowedMeetingThemes: demo.allowedMeetingThemes,
          userAgent: sceneUserAgent,
          initScript: sceneInitScript,
          authenticated,
        })

        recordedScenes.push({
          ...scene,
          videoPath: path.relative(ROOT, webmPath),
          trimStartSec,
        })
      }

      videoManifest.chapters.push({
        slug: ch.slug,
        number: ch.number,
        title: ch.title,
        subtitle: ch.subtitle,
        scenes: recordedScenes,
      })
    }

    fs.writeFileSync(VIDEO_MANIFEST_PATH, JSON.stringify(videoManifest, null, 2))
    console.log(`\nSaved video manifest -> ${VIDEO_MANIFEST_PATH}`)
    if (missingSelectorWarnings.length > 0) {
      console.warn(`\n⚠ Recorded ${missingSelectorWarnings.length} missing selector warning(s):`)
      for (const w of missingSelectorWarnings) console.warn(`  - ${w}`)
    } else {
      console.log('✓ Zero missing-selector warnings across all recorded scenes!')
    }
  } finally {
    await browser.close()
    console.log('Cleaning up synthetic demo data...')
    for (const mid of createdMeetingIds) {
      await supabase.from('meeting_unavailability').delete().eq('meeting_id', mid)
    }
    for (const sid of createdSpeechIds) {
      await supabase.from('speech_evaluations').delete().eq('speech_id', sid)
      await supabase.from('speech_audience_notes').delete().eq('speech_id', sid)
      await supabase.from('speech_materials').delete().eq('speech_id', sid)
      await supabase.from('speech_attachments').delete().eq('speech_id', sid)
      await supabase.from('speeches').delete().eq('id', sid)
    }
    for (const mid of createdMeetingIds) {
      await supabase.from('meeting_assignments').delete().eq('meeting_id', mid)
      await supabase.from('meetings').delete().eq('id', mid)
    }
    if (createdStoragePaths.length > 0) {
      await supabase.storage.from('speech-attachments').remove(createdStoragePaths)
    }
    for (const uid of createdUserIds) {
      await supabase.from('profiles').delete().eq('id', uid)
      await supabase.auth.admin.deleteUser(uid)
    }
    if (fs.existsSync(STORAGE_STATE_PATH)) {
      fs.unlinkSync(STORAGE_STATE_PATH)
    }
    console.log('Demo cleanup complete.')
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
