#!/usr/bin/env node
/**
 * Records all 6 Member Video Guide chapters against a local Next.js server
 * using 100% synthetic demo accounts (ZERO real member PII in any frame).
 *
 * Outputs raw WebM recordings per scene under exports/video-guide/work/video/
 * and exports/video-guide/work/video-manifest.json.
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

fs.mkdirSync(VIDEO_DIR, { recursive: true })
fs.mkdirSync(ASSETS_DIR, { recursive: true })

// Load .env.local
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

const STAMP = Date.now()
const PASSWORD = `GuideDemo!${STAMP}`
const DEMO_USERS = {
  margaret: {
    email: `margaret.reid-${STAMP}@guide.test`,
    name: 'Margaret Reid',
    bio: 'Long-time club member who loves storytelling, local history, and helping new speakers find their voice.',
    speeches: [
      { title: 'My First Three Minutes', pathway: 'F1', dateOffsetDays: -90, status: 'passed', outcome: 'passed' },
      { title: 'Why Libraries Matter', pathway: 'F2', dateOffsetDays: -45, status: 'passed', outcome: 'passed' },
    ],
  },
  david: {
    email: `david.grant-${STAMP}@guide.test`,
    name: 'David Grant',
    bio: 'Club evaluator and keen supporter of calm, encouraging feedback.',
    speeches: [
      { title: 'Building Calm Habits', pathway: 'F1', dateOffsetDays: -20, status: 'delivered', outcome: null },
    ],
  },
  priya: {
    email: `priya.nair-${STAMP}@guide.test`,
    name: 'Priya Nair',
    bio: 'Club Chair helping meetings run smoothly every fortnight.',
    speeches: [],
  },
}

const DEMO_NAMES = Object.values(DEMO_USERS).map((u) => u.name)

const createdUserIds = []
const createdMeetingIds = []
const createdSpeechIds = []
const createdStoragePaths = []

const OVERLAY_CSS = `
  #vg-cursor {
    position: fixed;
    top: 0;
    left: 0;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: rgba(14, 165, 233, 0.25);
    border: 2px solid #0ea5e9;
    box-shadow: 0 0 0 4px rgba(14, 165, 233, 0.18), 0 4px 12px rgba(0, 0, 0, 0.35);
    pointer-events: none;
    z-index: 2147483646;
    transform: translate(-100px, -100px);
    transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), width 0.2s, height 0.2s;
  }
  #vg-cursor.is-clicking {
    width: 38px;
    height: 38px;
    background: rgba(245, 158, 11, 0.35);
    border-color: #f59e0b;
  }
  #vg-callout {
    position: fixed;
    top: 16px;
    right: 16px;
    max-width: 340px;
    padding: 10px 16px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.92);
    color: #f8fafc;
    border: 1px solid rgba(56, 189, 248, 0.55);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.01em;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
    pointer-events: none;
    z-index: 2147483647;
    opacity: 0;
    transition: opacity 0.3s ease;
  }
  #vg-callout.is-visible {
    opacity: 1;
  }
  .vg-highlight-ring {
    outline: 3px solid #f59e0b !important;
    outline-offset: 4px !important;
    box-shadow: 0 0 0 6px rgba(245, 158, 11, 0.28) !important;
    transition: outline 0.2s ease, box-shadow 0.2s ease !important;
  }
`

async function injectOverlays(page, calloutText) {
  await page.evaluate(
    ({ css, callout }) => {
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
      let badge = document.getElementById('vg-callout')
      if (!badge) {
        badge = document.createElement('div')
        badge.id = 'vg-callout'
        document.body.appendChild(badge)
      }
      if (callout) {
        badge.textContent = callout
        badge.classList.add('is-visible')
      }
    },
    { css: OVERLAY_CSS, callout: calloutText },
  )
}

/**
 * Strictly masks/hides any real club member names, emails, or real meetings
 * that might appear in shared lists, ensuring ZERO real member PII in recordings.
 */
async function sanitizeNonDemoPii(page, allowedMeetingThemes) {
  await page.evaluate(
    ({ demoNames, allowedThemes }) => {
      const lowerDemo = demoNames.map((n) => n.toLowerCase())
      const isAllowedName = (text) => {
        const t = (text || '').trim().toLowerCase()
        if (!t) return true
        return lowerDemo.some((d) => t.includes(d))
      }

      // 1. Replace any non-demo member options inside <select> dropdowns
      for (const opt of document.querySelectorAll('select option')) {
        const v = opt.value
        if (!v || opt.textContent.toLowerCase().includes('select') || opt.textContent.toLowerCase().includes('open') || opt.textContent.toLowerCase().includes('none')) continue
        if (/^[0-9a-f-]{36}$/i.test(v) && !isAllowedName(opt.textContent)) {
          opt.remove()
        }
      }

      // 2. Replace any profile links to non-demo members in role rows
      for (const a of document.querySelectorAll('a[href^="/member/profile/"]')) {
        if (!isAllowedName(a.textContent)) {
          a.textContent = 'Club Member'
        }
      }

      // 3. Hide non-demo meeting cards on /member/dashboard (keep only our synthetic demo meetings)
      for (const card of document.querySelectorAll('.dash-meeting-item')) {
        const txt = card.textContent || ''
        if (!allowedThemes.some((th) => txt.includes(th))) {
          card.style.display = 'none'
        }
      }

      // 4. Strictly hide ALL non-demo club speech cards & empty meeting groups in "Give Feedback"
      for (const card of document.querySelectorAll('.club-speech-card, .audience-speech-card, .eval-card, .evaluation-card')) {
        const txt = (card.textContent || '').toLowerCase()
        if (!lowerDemo.some((d) => txt.includes(d))) {
          card.style.display = 'none'
        }
      }
      for (const group of document.querySelectorAll('.audience-group, .meeting-group')) {
        const cards = Array.from(group.querySelectorAll('.audience-speech-card, .club-speech-card'))
        const hasVisible = cards.some((c) => c.style.display !== 'none')
        if (cards.length > 0 && !hasVisible) {
          group.style.display = 'none'
        }
      }

      // 5. Hide non-demo member names anywhere inside .dash-role__status links
      for (const el of document.querySelectorAll('.dash-role__status')) {
        const txt = (el.textContent || '').trim()
        if (txt && txt !== 'You' && txt !== 'Open' && !isAllowedName(txt)) {
          el.textContent = 'Club Member'
        }
      }
      // 6. Hide Next.js dev badges or welcome dismissal clutter if desired
    },
    { demoNames: DEMO_NAMES, allowedThemes: allowedMeetingThemes },
  )
}

async function moveCursorTo(page, locator, { click = false, highlight = true, pauseAfter = 600 } = {}) {
  try {
    await locator.scrollIntoViewIfNeeded({ timeout: 5000 })
    const box = await locator.boundingBox({ timeout: 5000 })
    if (!box) return
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.evaluate(
      ({ px, py }) => {
        const c = document.getElementById('vg-cursor')
        if (c) c.style.transform = `translate(${px - 12}px, ${py - 12}px)`
      },
      { px: x, py: y },
    )
    if (highlight) {
      await locator.evaluate((el) => el.classList.add('vg-highlight-ring'))
    }
    await page.waitForTimeout(650)
    if (click) {
      await page.evaluate(() => {
        const c = document.getElementById('vg-cursor')
        if (c) c.classList.add('is-clicking')
      })
      await locator.click({ timeout: 5000 })
      await page.waitForTimeout(220)
      await page.evaluate(() => {
        const c = document.getElementById('vg-cursor')
        if (c) c.classList.remove('is-clicking')
      })
    }
    await page.waitForTimeout(pauseAfter)
    if (highlight) {
      await locator.evaluate((el) => el.classList.remove('vg-highlight-ring')).catch(() => {})
    }
  } catch {
    // Gracefully continue if element disappears on navigation
  }
}

async function signIn(page, email) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'load' })
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(PASSWORD)
  await page.locator('button[type="submit"]').click()
  await page.waitForURL(/\/(member|admin|onboarding)/, { timeout: 15000 })
}

async function waitRemaining(startMs, targetDurationSec) {
  const targetMs = Math.round((targetDurationSec + 0.5) * 1000)
  const elapsed = Date.now() - startMs
  if (elapsed < targetMs) {
    await new Promise((r) => setTimeout(r, targetMs - elapsed))
  }
}

async function createDemoAssets(browser) {
  // 1. Sample draft speech script (.txt)
  const scriptPath = path.join(ASSETS_DIR, 'draft-speech-script.txt')
  fs.writeFileSync(
    scriptPath,
    'Title: Stories That Bring Us Together\n\nOpening:\nGood evening, Chair, fellow speakers, and guests.\nHave you ever noticed how a simple story turns strangers into friends?\n',
    'utf8',
  )

  // 2. Sample handwritten evaluation slip image (.png)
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
  const now = new Date()
  const isoDay = (offset) => new Date(now.getTime() + offset * 86400000).toISOString().slice(0, 10)

  const pickFreeDate = async (startOffset, step = 1) => {
    for (let i = 0; i < 60; i++) {
      const candidate = isoDay(startOffset + i * step)
      const { data } = await supabase.from('meetings').select('id').eq('meeting_date', candidate).maybeSingle()
      if (!data) return candidate
    }
    throw new Error('Could not find free date for demo meeting')
  }

  // Create demo users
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

  // Place synthetic upcoming meeting BEFORE any existing upcoming meeting so it's Next Session
  const { data: earliestUpcoming } = await supabase
    .from('meetings')
    .select('meeting_date')
    .gte('meeting_date', isoDay(0))
    .order('meeting_date', { ascending: true })
    .limit(1)
    .maybeSingle()

  const upcomingTarget = earliestUpcoming
    ? Math.max(0, Math.round((new Date(`${earliestUpcoming.meeting_date}T12:00:00Z`) - now) / 86400000) - 1)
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

  // Past assignments: Margaret volunteered as Timekeeper -> earns volunteer immunity!
  const { data: pastAssignments, error: paErr } = await supabase
    .from('meeting_assignments')
    .insert([
      { meeting_id: pastMeeting.id, role_name: 'Chairperson', member_id: userIds.priya, assignment_source: 'volunteer', speech_title: null, speech_level: null },
      { meeting_id: pastMeeting.id, role_name: 'Timekeeper', member_id: userIds.margaret, assignment_source: 'volunteer', speech_title: null, speech_level: null },
      { meeting_id: pastMeeting.id, role_name: 'Speech 1', member_id: userIds.david, assignment_source: 'volunteer', speech_title: 'Building Calm Habits', speech_level: 'F1' },
      { meeting_id: pastMeeting.id, role_name: 'Evaluator 1', member_id: userIds.margaret, assignment_source: 'volunteer', speech_title: null, speech_level: null },
    ])
    .select('id, role_name')
  if (paErr) throw new Error(`Past assignments insert: ${paErr.message}`)

  // Upcoming assignments: open slots for volunteering demo
  const { error: uaErr } = await supabase.from('meeting_assignments').insert([
    { meeting_id: upcomingMeeting.id, role_name: 'Chairperson', member_id: userIds.priya, assignment_source: 'volunteer', speech_title: null, speech_level: null },
    { meeting_id: upcomingMeeting.id, role_name: 'Timekeeper', member_id: null, assignment_source: 'volunteer', speech_title: null, speech_level: null },
    { meeting_id: upcomingMeeting.id, role_name: 'Topics Chair', member_id: null, assignment_source: 'volunteer', speech_title: null, speech_level: null },
    { meeting_id: upcomingMeeting.id, role_name: 'Speech 1', member_id: userIds.david, assignment_source: 'volunteer', speech_title: 'Speaking With Ease', speech_level: 'F2' },
    { meeting_id: upcomingMeeting.id, role_name: 'Evaluator 1', member_id: null, assignment_source: 'volunteer', speech_title: null, speech_level: null },
  ])
  if (uaErr) throw new Error(`Upcoming assignments insert: ${uaErr.message}`)

  // Seed Margaret's speeches (F1 & F2 evaluated with speaker-private evaluation + audience note)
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

  // Seed David's recent speech assigned to Margaret for evaluation (so Ch. 5 shows an assigned eval!)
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

  // Seed Margaret's planned F3 speech (used for upload & visibility demo)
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

async function recordScene(
  browser,
  { outDir, slug, scene, setupFn, actionFn, allowedMeetingThemes, userAgent, initScript },
) {
  const isMobile = scene.viewport === 'mobile'
  const size = isMobile ? { width: 390, height: 780 } : { width: 1280, height: 720 }

  const context = await browser.newContext({
    viewport: size,
    userAgent: userAgent || undefined,
    recordVideo: {
      dir: outDir,
      size,
    },
    reducedMotion: 'no-preference',
  })
  if (initScript) {
    await context.addInitScript(initScript)
  }
  const page = await context.newPage()
  let videoPath = null

  try {
    await setupFn(page)
    await sanitizeNonDemoPii(page, allowedMeetingThemes)
    await injectOverlays(page, scene.callout)

    const startMs = Date.now()
    await actionFn(page)
    await waitRemaining(startMs, scene.duration)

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
  console.log(`  [rec] ${slug}/${scene.id} (${scene.viewport}, target ${scene.duration.toFixed(1)}s)`)
  return dest
}

async function main() {
  if (!fs.existsSync(AUDIO_MANIFEST_PATH)) {
    throw new Error('Missing audio-manifest.json. Run generate_audio.py first.')
  }
  const audioManifest = JSON.parse(fs.readFileSync(AUDIO_MANIFEST_PATH, 'utf8'))
  const browser = await chromium.launch({ headless: true })
  const onlyArg = process.argv.find((a) => a.startsWith('--only='))
  const onlySlugs = onlyArg
    ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean))
    : null
  const existingManifest =
    onlySlugs && fs.existsSync(VIDEO_MANIFEST_PATH)
      ? JSON.parse(fs.readFileSync(VIDEO_MANIFEST_PATH, 'utf8'))
      : null
  const videoManifest = { chapters: [] }

  try {
    const demo = await seedDemoData(browser)
    console.log('Seeded synthetic demo accounts & meetings cleanly.')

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

        // ── Chapter 1: Logging In & Setting Up Your Profile ──
        if (ch.slug === '01-logging-in-and-profile') {
          if (scene.id === 's1-login') {
            setupFn = async (page) => {
              await page.goto(`${BASE_URL}/login`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await moveCursorTo(page, page.locator('input[type="email"]'), { click: true, pauseAfter: 300 })
              await page.locator('input[type="email"]').type(DEMO_USERS.margaret.email, { delay: 35 })
              await moveCursorTo(page, page.locator('input[type="password"]'), { click: true, pauseAfter: 300 })
              await page.locator('input[type="password"]').fill(PASSWORD)
              await moveCursorTo(page, page.locator('button[type="submit"]'), { click: true, pauseAfter: 1200 })
            }
          } else if (scene.id === 's2-profile') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1000)
              await moveCursorTo(page, page.locator('nav a[href="/member/profile"]').first(), { click: true, pauseAfter: 1800 })
              await sanitizeNonDemoPii(page, demo.allowedMeetingThemes)
              await injectOverlays(page, scene.callout)
            }
          } else if (scene.id === 's3-update-profile') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/profile`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(800)
              const bioField = page.locator('textarea').first()
              if (await bioField.isVisible().catch(() => false)) {
                await moveCursorTo(page, bioField, { click: false, pauseAfter: 1400 })
              }
              const saveBtn = page.locator('button[type="submit"]').first()
              if (await saveBtn.isVisible().catch(() => false)) {
                await moveCursorTo(page, saveBtn, { click: false, pauseAfter: 1400 })
              }
              await page.evaluate(() => window.scrollTo({ top: 320, behavior: 'smooth' }))
            }
          }
        }

        // ── Chapter 2: Dashboard, Volunteering & Role Draw Immunity ──
        if (ch.slug === '02-dashboard-volunteering-immunity') {
          if (scene.id === 's1-dashboard') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1200)
              const nextCard = page.locator('.dash-next').first()
              await moveCursorTo(page, nextCard, { click: false, highlight: true, pauseAfter: 1800 })
              await page.evaluate(() => window.scrollBy({ top: 180, behavior: 'smooth' }))
            }
          } else if (scene.id === 's2-immunity') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(800)
              const banner = page.locator('.dash-immunity-banner').first()
              if (await banner.isVisible().catch(() => false)) {
                await moveCursorTo(page, banner, { click: false, highlight: true, pauseAfter: 3500 })
              }
            }
          } else if (scene.id === 's3-volunteer') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(900)
              const tkRow = page.locator('.dash-role', { hasText: 'Timekeeper' }).first()
              const volBtn = tkRow.getByRole('button', { name: /Volunteer/i }).first()
              if (await volBtn.isVisible().catch(() => false)) {
                await moveCursorTo(page, volBtn, { click: true, pauseAfter: 2500 })
                await sanitizeNonDemoPii(page, demo.allowedMeetingThemes)
                await injectOverlays(page, scene.callout)
              }
            }
          } else if (scene.id === 's4-away-and-drop') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(900)
              const dropBtn = page.getByRole('button', { name: /Drop/i }).first()
              if (await dropBtn.isVisible().catch(() => false)) {
                await moveCursorTo(page, dropBtn, { click: false, highlight: true, pauseAfter: 2200 })
              }
              const awayBtn = page.locator('.dash-away-btn').first()
              if (await awayBtn.isVisible().catch(() => false)) {
                await moveCursorTo(page, awayBtn, { click: true, pauseAfter: 2000 })
                // Undo so demo state stays clean
                await page.locator('.dash-away-btn').first().click().catch(() => {})
              }
            }
          }
        }

        // ── Chapter 3: Tracking ASC Pathways & Logging a Speech ──
        if (ch.slug === '03-asc-pathways-and-logging-speeches') {
          if (scene.id === 's1-overview') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/speeches?tab=progress`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1200)
              const banner = page.locator('.next-speech-banner, .speeches-banner').first()
              if (await banner.isVisible().catch(() => false)) {
                await moveCursorTo(page, banner, { click: false, highlight: true, pauseAfter: 2400 })
              }
            }
          } else if (scene.id === 's2-progress') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/speeches?tab=progress`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(900)
              await page.evaluate(() => window.scrollBy({ top: 320, behavior: 'smooth' }))
              await page.waitForTimeout(2600)
              await page.evaluate(() => window.scrollBy({ top: 280, behavior: 'smooth' }))
            }
          } else if (scene.id === 's3-add-speech') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/speeches?tab=speeches`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(900)
              const addBtn = page.getByRole('button', { name: /Add a Speech/i }).first()
              if (await addBtn.isVisible().catch(() => false)) {
                await moveCursorTo(page, addBtn, { click: true, pauseAfter: 1200 })
                const titleInput = page.locator('dialog[open] input[name="title"], input[name="title"]').first()
                if (await titleInput.isVisible().catch(() => false)) {
                  await moveCursorTo(page, titleInput, { click: true, pauseAfter: 200 })
                  await titleInput.type('Finding Calm Under Pressure', { delay: 35 })
                }
                await page.waitForTimeout(2200)
              }
            }
          } else if (scene.id === 's4-record') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/speeches?tab=record`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1400)
              await page.evaluate(() => window.scrollBy({ top: 280, behavior: 'smooth' }))
              await page.waitForTimeout(2000)
            }
          }
        }

        // ── Chapter 4: Uploading Speeches, Slides & Paper Slips Safely ──
        if (ch.slug === '04-private-speech-uploads-and-paper-slips') {
          if (scene.id === 's1-open-speech') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/speeches?tab=speeches`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1200)
              const card = page.locator(`#speech-${demo.margaretF3Id}`).first()
              if (await card.isVisible().catch(() => false)) {
                await moveCursorTo(page, card, { click: false, highlight: true, pauseAfter: 2200 })
              }
            }
          } else if (scene.id === 's2-visibility-lock') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/speeches?tab=speeches#speech-${demo.margaretF3Id}`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(800)
              const summary = page.locator(`#speech-${demo.margaretF3Id} summary`, { hasText: /script|upload|material|attach/i }).first()
              if (await summary.isVisible().catch(() => false)) {
                await moveCursorTo(page, summary, { click: true, pauseAfter: 900 })
              }
              const visSelect = page.locator(`#speech-${demo.margaretF3Id} select`).first()
              if (await visSelect.isVisible().catch(() => false)) {
                await moveCursorTo(page, visSelect, { click: false, highlight: true, pauseAfter: 2800 })
              }
            }
          } else if (scene.id === 's3-mobile-paper-slip') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/speeches?tab=speeches#speech-${demo.margaretF2Id}`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(900)
              const slipSummary = page.locator(`#speech-${demo.margaretF2Id} summary`, { hasText: /paper|slip|handwritten/i }).first()
              if (await slipSummary.isVisible().catch(() => false)) {
                await moveCursorTo(page, slipSummary, { click: true, pauseAfter: 900 })
              }
              await page.evaluate(() => window.scrollBy({ top: 180, behavior: 'smooth' }))
              await page.waitForTimeout(2200)
            }
          }
        }

        // ── Chapter 5: Giving & Reading Private Feedback ──
        if (ch.slug === '05-giving-and-reading-private-feedback') {
          if (scene.id === 's1-read-feedback') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/speeches?tab=speeches#speech-${demo.margaretF2Id}`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1000)
              const notifyToggle = page.locator('.notify-toggle__label').first()
              if (await notifyToggle.isVisible().catch(() => false)) {
                await moveCursorTo(page, notifyToggle, { click: false, highlight: true, pauseAfter: 1400 })
              }
              const card = page.locator(`#speech-${demo.margaretF2Id}`).first()
              if (await card.isVisible().catch(() => false)) {
                await card.scrollIntoViewIfNeeded().catch(() => {})
                await moveCursorTo(page, card, { click: false, highlight: true, pauseAfter: 2500 })
              }
            }
          } else if (scene.id === 's2-mobile-assigned-eval') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/speeches?tab=feedback`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1200)
              await sanitizeNonDemoPii(page, demo.allowedMeetingThemes)
              await page.evaluate(() => window.scrollBy({ top: 200, behavior: 'smooth' }))
              await page.waitForTimeout(2200)
            }
          } else if (scene.id === 's3-mobile-audience-note') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/speeches?tab=feedback`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(800)
              await sanitizeNonDemoPii(page, demo.allowedMeetingThemes)
              const noteBtn = page.locator('.audience-speech-card button', { hasText: /encouragement/i }).first()
              if (await noteBtn.isVisible().catch(() => false)) {
                await moveCursorTo(page, noteBtn, { click: true, pauseAfter: 1200 })
              }
              await page.evaluate(() => window.scrollBy({ top: 180, behavior: 'smooth' }))
              await page.waitForTimeout(2600)
            }
          }
        }

        // ── Chapter 6: Role Guides & Club Resources ──
        if (ch.slug === '06-role-guides-and-resources') {
          if (scene.id === 's1-resources-hub') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/resources`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1000)
              const guideCard = page.locator('.resources-guide-card').first()
              if (await guideCard.isVisible().catch(() => false)) {
                await moveCursorTo(page, guideCard, { click: false, highlight: true, pauseAfter: 1600 })
              }
              await page.evaluate(() => window.scrollBy({ top: 320, behavior: 'smooth' }))
            }
          } else if (scene.id === 's2-role-sheet') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/resources`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(900)
              const firstRole = page.locator('.resources-card').first()
              if (await firstRole.isVisible().catch(() => false)) {
                await moveCursorTo(page, firstRole, { click: true, pauseAfter: 1500 })
                await injectOverlays(page, scene.callout)
              }
              await page.evaluate(() => window.scrollBy({ top: 320, behavior: 'smooth' }))
              await page.waitForTimeout(1200)
              const pinBtn = page.locator('.pwa-pin-btn').first()
              if (await pinBtn.isVisible().catch(() => false)) {
                await pinBtn.scrollIntoViewIfNeeded().catch(() => {})
                await moveCursorTo(page, pinBtn, { click: false, highlight: true, pauseAfter: 1800 })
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
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1200)
              const banner = page.locator('.pwa-install-banner').first()
              if (await banner.isVisible().catch(() => false)) {
                await moveCursorTo(page, banner, { click: false, highlight: true, pauseAfter: 3500 })
              }
              const profileTab = page.locator('.portal-bottom-nav a[href="/member/profile"]').first()
              if (await profileTab.isVisible().catch(() => false)) {
                await moveCursorTo(page, profileTab, { click: true, pauseAfter: 1500 })
                await sanitizeNonDemoPii(page, demo.allowedMeetingThemes)
                await injectOverlays(page, scene.callout)
              } else {
                await page.goto(`${BASE_URL}/member/profile`, { waitUntil: 'load' })
                await sanitizeNonDemoPii(page, demo.allowedMeetingThemes)
                await injectOverlays(page, scene.callout)
              }
              const card = page.locator('.pwa-install-card').first()
              if (await card.isVisible().catch(() => false)) {
                await card.scrollIntoViewIfNeeded().catch(() => {})
                await moveCursorTo(page, card, { click: false, highlight: true, pauseAfter: 3000 })
              }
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
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/dashboard`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1600)
              const installBtn = page.locator('.pwa-install-banner button', { hasText: /Install app/i }).first()
              if (await installBtn.isVisible().catch(() => false)) {
                await moveCursorTo(page, installBtn, { click: false, highlight: true, pauseAfter: 2500 })
              } else {
                const banner = page.locator('.pwa-install-banner').first()
                if (await banner.isVisible().catch(() => false)) {
                  await moveCursorTo(page, banner, { click: false, highlight: true, pauseAfter: 2200 })
                }
              }
              const bottomNav = page.locator('.portal-bottom-nav').first()
              if (await bottomNav.isVisible().catch(() => false)) {
                await moveCursorTo(page, bottomNav, { click: false, highlight: true, pauseAfter: 2400 })
              }
              const statusPill = page.locator('.portal-nav__status-btn').first()
              if (await statusPill.isVisible().catch(() => false)) {
                await moveCursorTo(page, statusPill, { click: false, highlight: true, pauseAfter: 2200 })
              }
            }
          } else if (scene.id === 's3-save-offline-pdfs') {
            setupFn = async (page) => {
              await signIn(page, DEMO_USERS.margaret.email)
              await page.goto(`${BASE_URL}/member/resources`, { waitUntil: 'load' })
            }
            actionFn = async (page) => {
              await page.waitForTimeout(900)
              const roleLinks = await page.locator('.resources-card').evaluateAll((els) =>
                els.map((el) => el.getAttribute('href')).filter(Boolean),
              )
              // Prefer evaluator/chair or whichever role page has a pinnable PDF button
              const orderedLinks = [...roleLinks].sort((a, b) => {
                const score = (href) =>
                  href.includes('evaluator') ? 0 : href.includes('chair') ? 1 : 2
                return score(a) - score(b)
              })
              let targetHref = orderedLinks[0]
              for (const href of orderedLinks) {
                const probe = await page.context().newPage()
                try {
                  await probe.goto(`${BASE_URL}${href}`, { waitUntil: 'load' })
                  const count = await probe.locator('.pwa-pin-btn').count()
                  if (count > 0) {
                    targetHref = href
                    break
                  }
                } finally {
                  await probe.close()
                }
              }
              const cardLink = page.locator(`.resources-card[href="${targetHref}"]`).first()
              if (await cardLink.isVisible().catch(() => false)) {
                await cardLink.scrollIntoViewIfNeeded().catch(() => {})
                await moveCursorTo(page, cardLink, { click: true, pauseAfter: 1400 })
              } else if (targetHref) {
                await page.goto(`${BASE_URL}${targetHref}`, { waitUntil: 'load' })
              }
              await sanitizeNonDemoPii(page, demo.allowedMeetingThemes)
              await injectOverlays(page, scene.callout)
              const pinBtn = page.locator('.pwa-pin-btn').first()
              if (await pinBtn.isVisible().catch(() => false)) {
                await pinBtn.scrollIntoViewIfNeeded().catch(() => {})
                await moveCursorTo(page, pinBtn, { click: true, pauseAfter: 2500 })
              }
            }
          } else if (scene.id === 's4-offline-feedback-sync') {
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
            }
            actionFn = async (page) => {
              await page.waitForTimeout(1600)
              const speechesBtn = page.getByRole('button', { name: 'Speeches' }).first()
              if (await speechesBtn.isVisible().catch(() => false)) {
                await moveCursorTo(page, speechesBtn, { click: true, pauseAfter: 1200 })
              }
              const noteBtn = page.getByRole('button', { name: /Leave encouragement note/i }).first()
              if (await noteBtn.isVisible().catch(() => false)) {
                await noteBtn.scrollIntoViewIfNeeded().catch(() => {})
                await moveCursorTo(page, noteBtn, { click: true, pauseAfter: 700 })
              }
              const noteInput = page.locator('textarea').first()
              if (await noteInput.isVisible().catch(() => false)) {
                await moveCursorTo(page, noteInput, { click: true, pauseAfter: 250 })
                await noteInput.type('Wonderful opening story and calm pacing!', { delay: 32 })
              }
              const saveBtn = page.getByRole('button', { name: /Save note to Pending Sync/i }).first()
              if (await saveBtn.isVisible().catch(() => false)) {
                await moveCursorTo(page, saveBtn, { click: true, pauseAfter: 1000 })
              }
              const pendingPill = page.getByRole('button', { name: /Pending sync \(1\)/i }).first()
              if (await pendingPill.isVisible().catch(() => false)) {
                await moveCursorTo(page, pendingPill, { click: true, pauseAfter: 3200 })
              }
            }
          }
        }

        const webmPath = await recordScene(browser, {
          outDir: chOutDir,
          slug: ch.slug,
          scene,
          setupFn,
          actionFn,
          allowedMeetingThemes: demo.allowedMeetingThemes,
          userAgent: sceneUserAgent,
          initScript: sceneInitScript,
        })

        recordedScenes.push({
          ...scene,
          videoPath: path.relative(ROOT, webmPath),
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
    console.log('Demo cleanup complete.')
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
