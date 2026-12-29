#!/usr/bin/env node
/**
 * Studio Compositor & Uploader for Winchburgh Speakers Club Video Guides.
 *
 * Features:
 *  - 30fps animated Ken Burns intro cards over bespoke Nano Banana artwork
 *    (or auto-detected Google Flow Veo B-roll clips under scripts/video-guide/broll/).
 *  - Animated Concept Diagram interludes on key scenes (Immunity, 4 ASC Pathways,
 *    3 Privacy Locks, Offline Auto-Sync) seamlessly synced to beat 0 narration.
 *  - Clean non-overlapping studio stage framing:
 *      * Desktop: crisp 16:9 UI inside subtle deep-navy studio frame + lower-third strip.
 *      * Mobile: sleek titanium smartphone frame over Nano Banana studio backdrop
 *        with left-hand editorial guide panel & step checklist.
 *  - Chained FFmpeg `xfade` video crossfades + `acrossfade` audio joins (0.45s).
 *  - Broadcast audio mastering: looped ambient bed sidechain-ducked beneath narration
 *    (swelling gently on intros/outros), soft two-note chapter chimes on intro/outro,
 *    final loudness normalized to `-16 LUFS`.
 *  - Exact millisecond `.vtt` caption cues + `startSec` scene jump timestamps in
 *    `src/lib/video-guide-transcripts.json`.
 *  - Automatic `< 50 MB` Supabase Storage size guard on `full-tour.mp4`.
 *  - Portable spot-check frame extraction under `exports/video-guide/work/spotcheck/`.
 */

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const ART_DIR = path.join(__dirname, 'art')
const BROLL_DIR = path.join(__dirname, 'broll')
const EXPORTS_DIR = path.join(ROOT, 'exports', 'video-guide')
const WORK_DIR = path.join(EXPORTS_DIR, 'work')
const CARDS_DIR = path.join(WORK_DIR, 'cards')
const SEGMENTS_DIR = path.join(WORK_DIR, 'segments')
const SPOTCHECK_DIR = path.join(WORK_DIR, 'spotcheck')
const VIDEO_MANIFEST_PATH = path.join(WORK_DIR, 'video-manifest.json')
const AUDIO_MANIFEST_PATH = path.join(WORK_DIR, 'audio-manifest.json')
const DURATIONS_PATH = path.join(ROOT, 'src', 'lib', 'video-guide-durations.json')
const TRANSCRIPTS_PATH = path.join(ROOT, 'src', 'lib', 'video-guide-transcripts.json')

const XFADE_DUR = 0.45
const INTRO_DUR = 3.2
const OUTRO_DUR = 3.0
const FPS = 30
const SUPABASE_MAX_BYTES = 50 * 1024 * 1024
const REENCODE_THRESHOLD_BYTES = 45 * 1024 * 1024

fs.mkdirSync(CARDS_DIR, { recursive: true })
fs.mkdirSync(SEGMENTS_DIR, { recursive: true })
fs.mkdirSync(SPOTCHECK_DIR, { recursive: true })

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

function runFfmpeg(args) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' })
}

function ffprobeDuration(filePath) {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    { encoding: 'utf8' },
  ).trim()
  return Number.parseFloat(out)
}

function formatVttTime(seconds) {
  const safe = Math.max(0, seconds)
  const hrs = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = Math.floor(safe % 60)
  const ms = Math.round((safe - Math.floor(safe)) * 1000)
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms === 1000 ? 999 : ms).padStart(3, '0')}`
}

function formatDurationLabel(seconds) {
  const total = Math.max(1, Math.round(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function writeVtt(cues, outPath) {
  const lines = ['WEBVTT', '']
  cues.forEach((cue, i) => {
    lines.push(String(i + 1))
    lines.push(`${formatVttTime(cue.start)} --> ${formatVttTime(cue.end)}`)
    lines.push(cue.text)
    lines.push('')
  })
  fs.writeFileSync(outPath, lines.join('\n'), 'utf8')
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function existingPathOrNull(...candidates) {
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c
  }
  return null
}

async function renderOverlayPng(browser, html, outPath, { transparent = true } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  })
  const page = await ctx.newPage()
  await page.setContent(html, { waitUntil: 'load' })
  await page.screenshot({ path: outPath, omitBackground: transparent })
  await ctx.close()
}

function buildIntroOverlayHtml({ eyebrow, title, subtitle }) {
  return `<!doctype html>
<html>
<body style="margin:0;width:1280px;height:720px;background:linear-gradient(100deg, rgba(11,19,36,0.92) 0%, rgba(11,19,36,0.78) 48%, rgba(11,19,36,0.18) 100%);color:#f8fafc;position:relative;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;overflow:hidden;">
  <div style="position:absolute;inset:0;background:linear-gradient(180deg, rgba(11,19,36,0.15) 0%, rgba(11,19,36,0) 40%, rgba(11,19,36,0.55) 100%);"></div>
  <div style="position:relative;z-index:2;height:100%;display:flex;flex-direction:column;justify-content:center;padding:72px 88px;box-sizing:border-box;">
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:20px;">
      <span style="display:inline-block;width:36px;height:3px;border-radius:999px;background:#e2a84b;"></span>
      <span style="font-family:'JetBrains Mono',ui-monospace,monospace;font-size:15px;letter-spacing:0.2em;text-transform:uppercase;color:#f5c56b;font-weight:600;">${escapeHtml(eyebrow)}</span>
    </div>
    <h1 style="font-family:'Newsreader',Georgia,'Source Serif 4',serif;font-weight:500;font-size:58px;line-height:1.08;letter-spacing:-0.015em;margin:0 0 22px;max-width:740px;text-shadow:0 4px 24px rgba(0,0,0,0.45);">${escapeHtml(title)}</h1>
    <p style="font-size:23px;line-height:1.45;color:#dbe7f4;margin:0;max-width:640px;text-shadow:0 2px 14px rgba(0,0,0,0.4);">${escapeHtml(subtitle)}</p>
    <div style="position:absolute;bottom:44px;left:88px;display:flex;align-items:center;gap:10px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:13px;letter-spacing:0.14em;text-transform:uppercase;color:#94a3b8;">
      <span style="width:8px;height:8px;border-radius:50%;background:#1e8c84;display:inline-block;"></span>
      Winchburgh Speakers Club · Member Portal Guide
    </div>
  </div>
</body>
</html>`
}

function buildOutroOverlayHtml() {
  return `<!doctype html>
<html>
<body style="margin:0;width:1280px;height:720px;background:radial-gradient(circle at 50% 45%, rgba(11,19,36,0.52) 0%, rgba(11,19,36,0.82) 100%);color:#f8fafc;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:80px;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;">
  <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px;">
    <span style="width:28px;height:2px;background:#e2a84b;"></span>
    <span style="font-family:'JetBrains Mono',ui-monospace,monospace;font-size:14px;letter-spacing:0.22em;text-transform:uppercase;color:#f5c56b;font-weight:600;">Winchburgh Speakers Club</span>
    <span style="width:28px;height:2px;background:#e2a84b;"></span>
  </div>
  <h1 style="font-family:'Newsreader',Georgia,serif;font-weight:500;font-size:56px;line-height:1.12;margin:0 0 18px;text-shadow:0 4px 24px rgba(0,0,0,0.45);">Thank you for watching</h1>
  <p style="font-size:22px;color:#dbe7f4;margin:0;max-width:620px;line-height:1.45;">Questions on club night? Ask any committee member — we&apos;re always glad to help.</p>
</body>
</html>`
}

function buildConceptOverlayHtml({ eyebrow, title, bullets }) {
  const items = (bullets || [])
    .map(
      (b, idx) => `
      <div style="display:flex;align-items:flex-start;gap:16px;padding:14px 18px;border-radius:14px;background:rgba(15,23,42,0.72);border:1px solid rgba(226,168,75,0.28);backdrop-filter:blur(8px);">
        <span style="width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,#2d7fb8,#1e8c84);color:#f8fafc;font-family:'JetBrains Mono',monospace;font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${idx + 1}</span>
        <span style="font-size:20px;line-height:1.35;color:#f1f5f9;font-weight:500;">${escapeHtml(b)}</span>
      </div>`,
    )
    .join('')

  return `<!doctype html>
<html>
<body style="margin:0;width:1280px;height:720px;background:linear-gradient(95deg, rgba(11,19,36,0.92) 0%, rgba(11,19,36,0.82) 56%, rgba(11,19,36,0.26) 100%);color:#f8fafc;display:flex;flex-direction:column;justify-content:center;padding:64px 80px;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;">
  <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
    <span style="width:32px;height:3px;border-radius:999px;background:#e2a84b;"></span>
    <span style="font-family:'JetBrains Mono',ui-monospace,monospace;font-size:14px;letter-spacing:0.2em;text-transform:uppercase;color:#f5c56b;font-weight:600;">${escapeHtml(eyebrow)}</span>
  </div>
  <h2 style="font-family:'Newsreader',Georgia,serif;font-weight:500;font-size:48px;line-height:1.1;margin:0 0 28px;max-width:650px;text-shadow:0 4px 20px rgba(0,0,0,0.45);">${escapeHtml(title)}</h2>
  <div style="display:flex;flex-direction:column;gap:14px;max-width:560px;">
    ${items}
  </div>
</body>
</html>`
}

function buildDesktopFrameOverlayHtml({ chapterNum, sceneLabel, callout }) {
  return `<!doctype html>
<html>
<body style="margin:0;width:1280px;height:720px;background:transparent;position:relative;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;">
  <!-- Top & side studio vignette border framing 1224x648 screen at (28,14) -->
  <div style="position:absolute;left:28px;top:14px;width:1224px;height:648px;border-radius:12px;box-shadow:0 0 0 1px rgba(148,163,184,0.22), 0 0 0 60px #0b1324;box-sizing:border-box;"></div>
  <!-- Clean bottom lower-third strip completely outside portal UI -->
  <div style="position:absolute;left:0;right:0;bottom:0;height:56px;background:linear-gradient(90deg, rgba(11,19,36,0.98) 0%, rgba(15,23,42,0.98) 100%);border-top:1px solid rgba(148,163,184,0.16);display:flex;align-items:center;justify-content:space-between;padding:0 32px;box-sizing:border-box;">
    <div style="display:flex;align-items:center;gap:12px;">
      <span style="padding:3px 10px;border-radius:999px;background:rgba(45,127,184,0.22);border:1px solid rgba(45,127,184,0.45);color:#7dd3fc;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">Ch. ${escapeHtml(chapterNum)}</span>
      <span style="color:#f1f5f9;font-size:15px;font-weight:600;letter-spacing:-0.01em;">${escapeHtml(sceneLabel)}</span>
    </div>
    <div style="display:flex;align-items:center;gap:8px;color:#f5c56b;font-size:13.5px;font-weight:500;">
      <span style="width:6px;height:6px;border-radius:50%;background:#e2a84b;"></span>
      <span>${escapeHtml(callout)}</span>
    </div>
  </div>
</body>
</html>`
}

function buildMobileStudioOverlayHtml({ chapterNum, sceneLabel, callout, stepLabels }) {
  const steps = (stepLabels && stepLabels.length > 0 ? stepLabels : [callout])
    .map(
      (step, i) => `
      <div style="display:flex;align-items:flex-start;gap:12px;">
        <span style="width:24px;height:24px;border-radius:50%;background:rgba(30,140,132,0.28);border:1px solid rgba(30,140,132,0.65);color:#99f6e4;font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:2px;">${i + 1}</span>
        <span style="font-size:17px;line-height:1.38;color:#dbe7f4;">${escapeHtml(step)}</span>
      </div>`,
    )
    .join('')

  return `<!doctype html>
<html>
<body style="margin:0;width:1280px;height:720px;background:linear-gradient(100deg, rgba(11,19,36,0.88) 0%, rgba(11,19,36,0.68) 54%, rgba(11,19,36,0.52) 100%);color:#f8fafc;position:relative;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;">
  <!-- Left editorial guide panel (completely outside the phone screen!) -->
  <div style="position:absolute;left:76px;top:0;bottom:0;width:500px;display:flex;flex-direction:column;justify-content:center;">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:16px;">
      <span style="padding:3px 10px;border-radius:999px;background:rgba(226,168,75,0.18);border:1px solid rgba(226,168,75,0.45);color:#f5c56b;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">Chapter ${escapeHtml(chapterNum)} · On your phone</span>
    </div>
    <h2 style="font-family:'Newsreader',Georgia,serif;font-weight:500;font-size:44px;line-height:1.12;margin:0 0 26px;color:#f8fafc;text-shadow:0 4px 20px rgba(0,0,0,0.45);">${escapeHtml(sceneLabel)}</h2>
    <div style="display:flex;flex-direction:column;gap:15px;">
      ${steps}
    </div>
  </div>
  <!-- Refined titanium smartphone bezel positioned cleanly on the right (screen slot: x=734, y=34, w=336, h=648) -->
  <div style="position:absolute;left:718px;top:18px;width:368px;height:680px;border-radius:38px;background:linear-gradient(145deg,#334155 0%,#0f172a 55%,#1e293b 100%);padding:16px;box-sizing:border-box;box-shadow:0 32px 72px rgba(0,0,0,0.62), inset 0 0 0 1px rgba(255,255,255,0.18);">
    <div style="width:100%;height:100%;border-radius:24px;background:#020617;overflow:hidden;position:relative;"></div>
  </div>
  <!-- Subtle speaker pill inside top bezel -->
  <div style="position:absolute;left:862px;top:24px;width:80px;height:6px;border-radius:999px;background:#475569;opacity:0.75;"></div>
</body>
</html>`
}

/**
 * Generates an animated 30fps card segment (either looping a Google Flow Veo
 * B-roll clip if dropped into scripts/video-guide/broll/, or applying a smooth
 * Ken Burns zoompan over a bespoke Nano Banana illustration, or a navy gradient).
 */
function buildMotionCardSegment({
  brollMp4,
  artJpg,
  overlayPng,
  durationSec,
  outMp4,
  audioMp3 = null,
  audioStartOffsetSec = 0,
  kenBurnsDir = 'in',
}) {
  const frames = Math.max(2, Math.round(durationSec * FPS))
  const audioArgs = audioMp3
    ? ['-ss', audioStartOffsetSec.toFixed(3), '-i', audioMp3]
    : ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100']
  const audioMap = audioMp3
    ? `[2:a]apad=pad_dur=1.0,atrim=0:${durationSec.toFixed(3)},asetpts=PTS-STARTPTS[aout]`
    : `[2:a]atrim=0:${durationSec.toFixed(3)},asetpts=PTS-STARTPTS[aout]`

  if (brollMp4 && fs.existsSync(brollMp4)) {
    // Use user-supplied Google Flow Veo B-roll behind the crisp overlay!
    runFfmpeg([
      '-stream_loop', '-1',
      '-i', brollMp4,
      '-i', overlayPng,
      ...audioArgs,
      '-filter_complex',
      `[0:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,fps=${FPS},eq=brightness=-0.06:saturation=0.95[bg];[bg][1:v]overlay=0:0:format=auto,format=yuv420p[vout];${audioMap}`,
      '-map', '[vout]',
      '-map', '[aout]',
      '-t', durationSec.toFixed(3),
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '22',
      '-c:a', 'aac',
      '-ar', '44100',
      '-ac', '2',
      '-b:a', '128k',
      '-movflags', '+faststart',
      outMp4,
    ])
    return 'veo'
  }

  if (artJpg && fs.existsSync(artJpg)) {
    const zExpr =
      kenBurnsDir === 'out'
        ? `if(eq(on,0),1.08,max(1.0,zoom-0.08/${frames}))`
        : `min(1.08,1.0+0.08*on/${frames})`
    runFfmpeg([
      '-loop', '1',
      '-i', artJpg,
      '-i', overlayPng,
      ...audioArgs,
      '-filter_complex',
      `[0:v]scale=1600:900:force_original_aspect_ratio=increase,crop=1600:900,zoompan=z='${zExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1280x720:fps=${FPS}[bg];[bg][1:v]overlay=0:0:format=auto,format=yuv420p[vout];${audioMap}`,
      '-map', '[vout]',
      '-map', '[aout]',
      '-t', durationSec.toFixed(3),
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '22',
      '-c:a', 'aac',
      '-ar', '44100',
      '-ac', '2',
      '-b:a', '128k',
      '-movflags', '+faststart',
      outMp4,
    ])
    return 'nano-banana'
  }

  // Pure gradient fallback (should never happen once art is generated)
  runFfmpeg([
    '-f', 'lavfi',
    '-i', `color=c=#0b1324:s=1280x720:r=${FPS}`,
    '-i', overlayPng,
    ...audioArgs,
    '-filter_complex',
    `[0:v][1:v]overlay=0:0:format=auto,format=yuv420p[vout];${audioMap}`,
    '-map', '[vout]',
    '-map', '[aout]',
    '-t', durationSec.toFixed(3),
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '22',
    '-c:a', 'aac',
    '-ar', '44100',
    '-ac', '2',
    '-b:a', '128k',
    '-movflags', '+faststart',
    outMp4,
  ])
  return 'fallback'
}

/**
 * Joins an ordered list of MP4 segments (all 1280x720 30fps stereo 44.1kHz)
 * with smooth `xfade` video crossfades and `acrossfade` audio joins.
 * Returns cumulative start offsets of each segment in the joined timeline.
 */
function joinSegmentsWithXfade(segmentFiles, durations, outMp4, fadeDur = XFADE_DUR) {
  if (segmentFiles.length === 1) {
    fs.copyFileSync(segmentFiles[0], outMp4)
    return [0]
  }

  const inputArgs = []
  for (const f of segmentFiles) {
    inputArgs.push('-i', f)
  }

  const vFilters = []
  const aFilters = []
  for (let i = 0; i < segmentFiles.length; i++) {
    vFilters.push(`[${i}:v]fps=${FPS},settb=1/${FPS * 512},format=yuv420p[vn${i}]`)
    aFilters.push(`[${i}:a]aresample=44100,aformat=channel_layouts=stereo[an${i}]`)
  }
  const startOffsets = [0]
  let runningDur = durations[0]
  let prevV = '[vn0]'
  let prevA = '[an0]'

  for (let i = 1; i < segmentFiles.length; i++) {
    const safeFade = Math.min(fadeDur, Math.min(runningDur, durations[i]) * 0.4)
    const offset = Math.max(0, runningDur - safeFade)
    startOffsets.push(offset)
    const outV = i === segmentFiles.length - 1 ? '[vout]' : `[vx${i}]`
    const outA = i === segmentFiles.length - 1 ? '[aout]' : `[ax${i}]`
    vFilters.push(
      `${prevV}[vn${i}]xfade=transition=fade:duration=${safeFade.toFixed(3)}:offset=${offset.toFixed(3)}${outV}`,
    )
    aFilters.push(`${prevA}[an${i}]acrossfade=d=${safeFade.toFixed(3)}:c1=tri:c2=tri${outA}`)
    prevV = outV
    prevA = outA
    runningDur = offset + durations[i]
  }

  const filterGraph = [...vFilters, ...aFilters].join(';')
  runFfmpeg([
    ...inputArgs,
    '-filter_complex', filterGraph,
    '-map', '[vout]',
    '-map', '[aout]',
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '23',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-ar', '44100',
    '-ac', '2',
    '-b:a', '128k',
    '-movflags', '+faststart',
    outMp4,
  ])
  return startOffsets
}

/**
 * Applies broadcast audio mastering to a joined chapter/tour MP4:
 *   - Loops subtle ambient bed beneath narration
 *   - Sidechain-ducks bed smoothly under speech (~-26 dB under voice, gently warmer on intros/outros)
 *   - Layers soft chapter chime at intro start & outro start
 *   - Normalizes final output loudness to `-16 LUFS`
 */
function masterAudioWithBed({ inMp4, outMp4, ambientBedWav, chimeWav, totalDur, chimeOffsets = [0.15] }) {
  if (!ambientBedWav || !fs.existsSync(ambientBedWav)) {
    fs.copyFileSync(inMp4, outMp4)
    return
  }

  const hasChime = chimeWav && fs.existsSync(chimeWav)
  const inputs = ['-i', inMp4, '-stream_loop', '-1', '-i', ambientBedWav]
  if (hasChime) {
    inputs.push('-i', chimeWav)
  }

  const fadeOutStart = Math.max(0.2, totalDur - 1.4)
  const parts = [
    // Split narration into dry voice + sidechain trigger
    `[0:a]asplit=2[vo_dry][vo_sc]`,
    // Trim & shape ambient bed
    `[1:a]atrim=0:${totalDur.toFixed(3)},asetpts=PTS-STARTPTS,volume=0.22,afade=t=in:st=0:d=1.0,afade=t=out:st=${fadeOutStart.toFixed(3)}:d=1.3[bed_raw]`,
    // Duck ambient bed cleanly under speech
    `[bed_raw][vo_sc]sidechaincompress=threshold=0.03:ratio=5:attack=180:release=650:makeup=1[bed_ducked]`,
  ]

  let mixInputs = `[vo_dry][bed_ducked]`
  let mixCount = 2

  if (hasChime && chimeOffsets.length > 0) {
    const chimeSplits = chimeOffsets.map((_, i) => `[ch${i}]`).join('')
    if (chimeOffsets.length === 1) {
      const ms = Math.round(chimeOffsets[0] * 1000)
      parts.push(`[2:a]volume=0.38,adelay=${ms}|${ms}[chm0]`)
      mixInputs += `[chm0]`
      mixCount += 1
    } else {
      parts.push(`[2:a]asplit=${chimeOffsets.length}${chimeSplits}`)
      chimeOffsets.forEach((off, i) => {
        const ms = Math.round(off * 1000)
        parts.push(`[ch${i}]volume=0.35,adelay=${ms}|${ms}[chm${i}]`)
        mixInputs += `[chm${i}]`
        mixCount += 1
      })
    }
  }

  parts.push(
    `${mixInputs}amix=inputs=${mixCount}:duration=first:dropout_transition=0:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`,
  )

  runFfmpeg([
    ...inputs,
    '-filter_complex', parts.join(';'),
    '-map', '0:v',
    '-map', '[aout]',
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-ar', '44100',
    '-ac', '2',
    '-b:a', '128k',
    '-movflags', '+faststart',
    outMp4,
  ])
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(VIDEO_MANIFEST_PATH, 'utf8'))
  const audioManifest = fs.existsSync(AUDIO_MANIFEST_PATH)
    ? JSON.parse(fs.readFileSync(AUDIO_MANIFEST_PATH, 'utf8'))
    : null
  const ambientBedWav = audioManifest?.ambientBedPath
    ? path.join(ROOT, audioManifest.ambientBedPath)
    : path.join(WORK_DIR, 'audio-bed', 'ambient-bed.wav')
  const chimeWav = audioManifest?.chapterChimePath
    ? path.join(ROOT, audioManifest.chapterChimePath)
    : path.join(WORK_DIR, 'audio-bed', 'chapter-chime.wav')

  const browser = await chromium.launch({ headless: true })
  const durationsOut = {}
  const transcriptsOut = { 'full-tour': [] }
  const chapterOutputs = []

  try {
    // Shared animated outro card
    const outroOverlayPng = path.join(CARDS_DIR, 'outro-overlay.png')
    await renderOverlayPng(browser, buildOutroOverlayHtml(), outroOverlayPng)
    const outroMp4 = path.join(SEGMENTS_DIR, 'outro.mp4')
    const outroSrc = buildMotionCardSegment({
      brollMp4: existingPathOrNull(path.join(BROLL_DIR, 'outro.mp4')),
      artJpg: existingPathOrNull(path.join(ART_DIR, 'backdrop-outro.jpg')),
      overlayPng: outroOverlayPng,
      durationSec: OUTRO_DUR,
      outMp4: outroMp4,
      kenBurnsDir: 'out',
    })
    console.log(`Built shared outro card (${outroSrc}).`)

    const mobileBackdropArt = existingPathOrNull(path.join(ART_DIR, 'backdrop-mobile-studio.jpg'))

    for (const ch of manifest.chapters) {
      console.log(`\nAssembling ${ch.slug}...`)
      const chSegDir = path.join(SEGMENTS_DIR, ch.slug)
      fs.mkdirSync(chSegDir, { recursive: true })

      // 1) Animated Chapter Intro Card (+ crisp poster JPEG)
      const introArt = existingPathOrNull(path.join(ART_DIR, `cover-${ch.slug}.jpg`))
      const introBroll = existingPathOrNull(
        path.join(BROLL_DIR, `${ch.slug}-intro.mp4`),
        path.join(BROLL_DIR, 'default-intro.mp4'),
      )
      const introOverlayPng = path.join(CARDS_DIR, `${ch.slug}-intro-overlay.png`)
      await renderOverlayPng(
        browser,
        buildIntroOverlayHtml({
          eyebrow: `Chapter ${ch.number}`,
          title: ch.title,
          subtitle: ch.subtitle,
        }),
        introOverlayPng,
      )
      const introMp4 = path.join(chSegDir, 'intro.mp4')
      const introSourceKind = buildMotionCardSegment({
        brollMp4: introBroll,
        artJpg: introArt,
        overlayPng: introOverlayPng,
        durationSec: INTRO_DUR,
        outMp4: introMp4,
        kenBurnsDir: 'in',
      })
      console.log(`  intro background: ${introSourceKind}`)

      // Crisp poster JPEG directly from Nano Banana cover + typography overlay
      const chPoster = path.join(EXPORTS_DIR, `${ch.slug}.jpg`)
      if (introArt) {
        runFfmpeg([
          '-i', introArt,
          '-i', introOverlayPng,
          '-filter_complex', '[0:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720[bg];[bg][1:v]overlay=0:0:format=auto',
          '-q:v', '3',
          chPoster,
        ])
      } else {
        runFfmpeg(['-ss', '1.0', '-i', introMp4, '-frames:v', '1', '-q:v', '3', chPoster])
      }

      const segmentFiles = [introMp4]
      const segmentDurations = [ffprobeDuration(introMp4)]
      const segmentSceneMeta = [{ kind: 'intro', label: null, cues: [] }]

      // 2) Render each scene (with optional Concept Plate interlude for beat 0!)
      for (const scene of ch.scenes) {
        const rawWebm = path.join(ROOT, scene.videoPath)
        const audioMp3 = path.join(ROOT, scene.audioPath)
        const audioDur = ffprobeDuration(audioMp3)
        const totalSceneDur = audioDur + 0.35
        const trimStart = Math.max(0, Number(scene.trimStartSec || 0))
        const cues = scene.cues || []

        const conceptPlate = scene.conceptPlate
        const hasConcept =
          conceptPlate && cues.length >= 2 && Number(cues[1].start) >= 2.2

        if (hasConcept) {
          const conceptArt = existingPathOrNull(path.join(ART_DIR, conceptPlate.art))
          const conceptDur = Math.max(3.0, Math.min(totalSceneDur - 2.0, Number(cues[1].start) + 0.15))
          const conceptOverlayPng = path.join(CARDS_DIR, `${ch.slug}-${scene.id}-concept.png`)
          await renderOverlayPng(
            browser,
            buildConceptOverlayHtml({
              eyebrow: conceptPlate.eyebrow,
              title: conceptPlate.title,
              bullets: conceptPlate.bullets,
            }),
            conceptOverlayPng,
          )
          const conceptMp4 = path.join(chSegDir, `${scene.id}-concept.mp4`)
          buildMotionCardSegment({
            brollMp4: null,
            artJpg: conceptArt,
            overlayPng: conceptOverlayPng,
            durationSec: conceptDur,
            outMp4: conceptMp4,
            audioMp3,
            audioStartOffsetSec: 0,
            kenBurnsDir: 'in',
          })

          // UI portion starts cleanly after concept plate (accounting for xfade overlap)
          const uiAudioOffset = Math.max(0, conceptDur - XFADE_DUR)
          const uiDur = Math.max(2.0, totalSceneDur - uiAudioOffset)
          const uiTrimStart = trimStart + uiAudioOffset
          const uiMp4 = path.join(chSegDir, `${scene.id}-ui.mp4`)

          await renderStudioUiSegment({
            browser,
            ch,
            scene,
            rawWebm,
            audioMp3,
            videoTrimStart: uiTrimStart,
            audioStartOffset: uiAudioOffset,
            durationSec: uiDur,
            outMp4: uiMp4,
            mobileBackdropArt,
          })

          const conceptActualDur = ffprobeDuration(conceptMp4)
          const uiActualDur = ffprobeDuration(uiMp4)
          const conceptCues = cues
            .filter((c) => c.start < uiAudioOffset + 0.1)
            .map((c) => ({ start: c.start, end: Math.min(conceptActualDur, c.end), text: c.text }))
          const uiCues = cues
            .filter((c) => c.start >= uiAudioOffset + 0.1)
            .map((c) => ({
              start: Math.max(0, c.start - uiAudioOffset),
              end: Math.min(uiActualDur, c.end - uiAudioOffset),
              text: c.text,
            }))

          segmentFiles.push(conceptMp4, uiMp4)
          segmentDurations.push(conceptActualDur, uiActualDur)
          segmentSceneMeta.push(
            { kind: 'scene-start', label: scene.label, narration: scene.narration, cues: conceptCues },
            { kind: 'scene-cont', label: null, cues: uiCues },
          )
        } else {
          const segMp4 = path.join(chSegDir, `${scene.id}.mp4`)
          await renderStudioUiSegment({
            browser,
            ch,
            scene,
            rawWebm,
            audioMp3,
            videoTrimStart: trimStart,
            audioStartOffset: 0,
            durationSec: totalSceneDur,
            outMp4: segMp4,
            mobileBackdropArt,
          })
          const segActualDur = ffprobeDuration(segMp4)
          segmentFiles.push(segMp4)
          segmentDurations.push(segActualDur)
          segmentSceneMeta.push({
            kind: 'scene-start',
            label: scene.label,
            narration: scene.narration,
            cues: cues.map((c) => ({
              start: c.start,
              end: Math.min(segActualDur, c.end),
              text: c.text,
            })),
          })
        }
      }

      segmentFiles.push(outroMp4)
      segmentDurations.push(ffprobeDuration(outroMp4))
      segmentSceneMeta.push({ kind: 'outro', label: null, cues: [] })

      // 3) Smooth xfade + acrossfade join
      const chRawMp4 = path.join(chSegDir, `${ch.slug}-raw.mp4`)
      const startOffsets = joinSegmentsWithXfade(segmentFiles, segmentDurations, chRawMp4, XFADE_DUR)
      const rawDur = ffprobeDuration(chRawMp4)

      // 4) Broadcast audio master (ducked ambient bed + intro/outro chimes + -16 LUFS)
      const chMp4 = path.join(EXPORTS_DIR, `${ch.slug}.mp4`)
      const outroOffset = startOffsets[startOffsets.length - 1]
      masterAudioWithBed({
        inMp4: chRawMp4,
        outMp4: chMp4,
        ambientBedWav,
        chimeWav,
        totalDur: rawDur,
        chimeOffsets: [0.15, Math.max(1.0, outroOffset + 0.1)],
      })

      // 5) Compute exact millisecond VTT cues & transcript startSec timestamps
      const chapterCues = []
      transcriptsOut[ch.slug] = []
      segmentSceneMeta.forEach((meta, idx) => {
        const segStart = startOffsets[idx]
        if (meta.kind === 'scene-start') {
          transcriptsOut[ch.slug].push({
            label: meta.label,
            text: meta.narration,
            startSec: Math.round(segStart),
          })
        }
        for (const cue of meta.cues) {
          chapterCues.push({
            start: segStart + cue.start,
            end: segStart + cue.end,
            text: cue.text,
          })
        }
      })

      const chVtt = path.join(EXPORTS_DIR, `${ch.slug}.vtt`)
      writeVtt(chapterCues, chVtt)

      // 6) Extract spot-check frames
      const finalDur = ffprobeDuration(chMp4)
      runFfmpeg(['-ss', '1.4', '-i', chMp4, '-frames:v', '1', '-q:v', '3', path.join(SPOTCHECK_DIR, `${ch.slug}-01-intro.jpg`)])
      const firstSceneStart = startOffsets[1] ?? INTRO_DUR
      runFfmpeg(['-ss', String(Math.min(finalDur - 2, firstSceneStart + 3.5).toFixed(1)), '-i', chMp4, '-frames:v', '1', '-q:v', '3', path.join(SPOTCHECK_DIR, `${ch.slug}-02-mid.jpg`)])
      if (ch.scenes.some((s) => s.viewport === 'mobile')) {
        runFfmpeg(['-ss', String(Math.max(firstSceneStart + 2, finalDur - 10).toFixed(1)), '-i', chMp4, '-frames:v', '1', '-q:v', '3', path.join(SPOTCHECK_DIR, `${ch.slug}-03-mobile.jpg`)])
      }
      if (ch.scenes.some((s) => s.conceptPlate)) {
        const cIdx = segmentSceneMeta.findIndex((m) => m.kind === 'scene-start' && m.cues.length > 0 && segmentFiles[segmentSceneMeta.indexOf(m)].includes('-concept'))
        if (cIdx > 0) {
          runFfmpeg(['-ss', String((startOffsets[cIdx] + 1.8).toFixed(1)), '-i', chMp4, '-frames:v', '1', '-q:v', '3', path.join(SPOTCHECK_DIR, `${ch.slug}-02b-concept.jpg`)])
        }
      }

      const sizeMb = (fs.statSync(chMp4).size / (1024 * 1024)).toFixed(2)
      durationsOut[ch.slug] = formatDurationLabel(finalDur)
      console.log(`  ✓ ${ch.slug}.mp4 (${durationsOut[ch.slug]}, ${sizeMb} MB)`)

      chapterOutputs.push({
        slug: ch.slug,
        number: ch.number,
        mp4: chMp4,
        vtt: chVtt,
        poster: chPoster,
        duration: finalDur,
        cues: chapterCues,
        transcript: transcriptsOut[ch.slug],
        segmentFilesNoOutro: segmentFiles.slice(0, -1),
        segmentDurationsNoOutro: segmentDurations.slice(0, -1),
        segmentMetaNoOutro: segmentSceneMeta.slice(0, -1),
      })
    }

    // ── Stitch Complete Member Tour (`full-tour`) ──
    console.log('\nStitching full-tour...')
    const tourArt = existingPathOrNull(path.join(ART_DIR, 'cover-full-tour.jpg'))
    const tourBroll = existingPathOrNull(
      path.join(BROLL_DIR, 'full-tour-intro.mp4'),
      path.join(BROLL_DIR, 'default-intro.mp4'),
    )
    const tourIntroOverlayPng = path.join(CARDS_DIR, 'full-tour-intro-overlay.png')
    await renderOverlayPng(
      browser,
      buildIntroOverlayHtml({
        eyebrow: 'Complete Member Tour',
        title: 'Your Winchburgh Speakers Club Portal',
        subtitle: 'Seven calm, bite-sized chapters from signing in to installing the phone app',
      }),
      tourIntroOverlayPng,
    )
    const tourIntroMp4 = path.join(SEGMENTS_DIR, 'full-tour-intro.mp4')
    buildMotionCardSegment({
      brollMp4: tourBroll,
      artJpg: tourArt,
      overlayPng: tourIntroOverlayPng,
      durationSec: INTRO_DUR,
      outMp4: tourIntroMp4,
      kenBurnsDir: 'in',
    })

    const tourPoster = path.join(EXPORTS_DIR, 'full-tour.jpg')
    if (tourArt) {
      runFfmpeg([
        '-i', tourArt,
        '-i', tourIntroOverlayPng,
        '-filter_complex', '[0:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720[bg];[bg][1:v]overlay=0:0:format=auto',
        '-q:v', '3',
        tourPoster,
      ])
    } else {
      runFfmpeg(['-ss', '1.0', '-i', tourIntroMp4, '-frames:v', '1', '-q:v', '3', tourPoster])
    }

    // Join each chapter body (without outro) into an intermediate clip with smooth xfade,
    // then concat intermediate chapter bodies + tour intro + outro using fast stream copy
    // (or short xfade) to keep memory clean & speed high.
    const tourParts = [tourIntroMp4]
    const tourPartDurations = [ffprobeDuration(tourIntroMp4)]
    const tourPartMeta = [{ kind: 'tour-intro', chNum: 0, startInPart: [] }]

    for (const co of chapterOutputs) {
      const chBodyMp4 = path.join(SEGMENTS_DIR, co.slug, 'body-xfade.mp4')
      const bodyOffsets = joinSegmentsWithXfade(
        co.segmentFilesNoOutro,
        co.segmentDurationsNoOutro,
        chBodyMp4,
        XFADE_DUR,
      )
      tourParts.push(chBodyMp4)
      tourPartDurations.push(ffprobeDuration(chBodyMp4))
      tourPartMeta.push({
        kind: 'chapter-body',
        chNum: co.number,
        offsets: bodyOffsets,
        meta: co.segmentMetaNoOutro,
      })
    }
    tourParts.push(outroMp4)
    tourPartDurations.push(ffprobeDuration(outroMp4))
    tourPartMeta.push({ kind: 'outro', chNum: 0 })

    // Fast concat of already-xfaded chapter bodies (all share identical codec/fps/sample rate)
    const tourConcatTxt = path.join(SEGMENTS_DIR, 'full-tour-concat.txt')
    fs.writeFileSync(
      tourConcatTxt,
      tourParts.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'),
      'utf8',
    )
    const tourRawMp4 = path.join(SEGMENTS_DIR, 'full-tour-raw.mp4')
    runFfmpeg(['-f', 'concat', '-safe', '0', '-i', tourConcatTxt, '-c', 'copy', '-movflags', '+faststart', tourRawMp4])

    const tourChimeOffsets = [0.15]
    const tourCues = []
    let cursor = 0
    for (let i = 0; i < tourParts.length; i++) {
      const info = tourPartMeta[i]
      if (info.kind === 'chapter-body') {
        tourChimeOffsets.push(cursor + 0.1)
        info.meta.forEach((m, idx) => {
          const segStart = cursor + info.offsets[idx]
          if (m.kind === 'scene-start') {
            transcriptsOut['full-tour'].push({
              label: `Ch. ${info.chNum} · ${m.label}`,
              text: m.narration,
              startSec: Math.round(segStart),
            })
          }
          for (const c of m.cues) {
            tourCues.push({ start: segStart + c.start, end: segStart + c.end, text: c.text })
          }
        })
      } else if (info.kind === 'outro') {
        tourChimeOffsets.push(cursor + 0.1)
      }
      cursor += tourPartDurations[i]
    }

    const tourMp4 = path.join(EXPORTS_DIR, 'full-tour.mp4')
    masterAudioWithBed({
      inMp4: tourRawMp4,
      outMp4: tourMp4,
      ambientBedWav,
      chimeWav,
      totalDur: cursor,
      chimeOffsets: tourChimeOffsets,
    })

    // Guard against Supabase Storage 50 MB limit
    let tourBytes = fs.statSync(tourMp4).size
    if (tourBytes > REENCODE_THRESHOLD_BYTES) {
      console.log(`  full-tour.mp4 is ${(tourBytes / 1048576).toFixed(2)} MB — compressing to stay safely under 50 MB...`)
      const tourCompactMp4 = path.join(SEGMENTS_DIR, 'full-tour-compact.mp4')
      runFfmpeg([
        '-i', tourMp4,
        '-c:v', 'libx264',
        '-preset', 'medium',
        '-crf', '26',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'copy',
        '-movflags', '+faststart',
        tourCompactMp4,
      ])
      fs.renameSync(tourCompactMp4, tourMp4)
      tourBytes = fs.statSync(tourMp4).size
    }
    if (tourBytes > SUPABASE_MAX_BYTES) {
      throw new Error(`full-tour.mp4 exceeds 50 MB (${(tourBytes / 1048576).toFixed(2)} MB).`)
    }

    const tourVtt = path.join(EXPORTS_DIR, 'full-tour.vtt')
    writeVtt(tourCues, tourVtt)

    const tourDur = ffprobeDuration(tourMp4)
    durationsOut['full-tour'] = formatDurationLabel(tourDur)
    console.log(`  ✓ full-tour.mp4 (${durationsOut['full-tour']}, ${(tourBytes / 1048576).toFixed(2)} MB)`)

    fs.writeFileSync(DURATIONS_PATH, JSON.stringify(durationsOut, null, 2) + '\n', 'utf8')
    fs.writeFileSync(TRANSCRIPTS_PATH, JSON.stringify(transcriptsOut, null, 2) + '\n', 'utf8')
    console.log(`Updated ${DURATIONS_PATH}`)
    console.log(`Updated ${TRANSCRIPTS_PATH}`)

    if (process.argv.includes('--skip-upload')) {
      console.log('\nSkipping Supabase upload (--skip-upload passed).')
      return
    }

    // Upload all 8 videos, captions, and posters to private bucket `portal-guides`
    const env = loadEnv()
    const supabase = createClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } },
    )

    const uploadTargets = [
      { slug: 'full-tour', mp4: tourMp4, vtt: tourVtt, poster: tourPoster },
      ...chapterOutputs.map((c) => ({ slug: c.slug, mp4: c.mp4, vtt: c.vtt, poster: c.poster })),
    ]

    for (const target of uploadTargets) {
      const files = [
        { name: `${target.slug}.mp4`, file: target.mp4, type: 'video/mp4' },
        { name: `${target.slug}.vtt`, file: target.vtt, type: 'text/vtt' },
        { name: `${target.slug}.jpg`, file: target.poster, type: 'image/jpeg' },
      ]
      for (const f of files) {
        const body = fs.readFileSync(f.file)
        const { error } = await supabase.storage
          .from('portal-guides')
          .upload(f.name, body, { contentType: f.type, upsert: true })
        if (error) throw new Error(`Upload failed for ${f.name}: ${error.message}`)
      }
      console.log(`  ↑ Uploaded ${target.slug} (.mp4, .vtt, .jpg)`)
    }
    console.log(`\nAll ${uploadTargets.length} video guides uploaded to private bucket portal-guides!`)
  } finally {
    await browser.close()
  }
}

async function renderStudioUiSegment({
  browser,
  ch,
  scene,
  rawWebm,
  audioMp3,
  videoTrimStart,
  audioStartOffset,
  durationSec,
  outMp4,
  mobileBackdropArt,
}) {
  if (scene.viewport === 'mobile') {
    const mobileOverlayPng = path.join(CARDS_DIR, `${ch.slug}-${scene.id}-mobile-overlay.png`)
    await renderOverlayPng(
      browser,
      buildMobileStudioOverlayHtml({
        chapterNum: ch.number,
        sceneLabel: scene.label,
        callout: scene.callout,
        stepLabels: scene.stepLabels,
      }),
      mobileOverlayPng,
    )
    const bgArgs = mobileBackdropArt
      ? ['-loop', '1', '-i', mobileBackdropArt]
      : ['-f', 'lavfi', '-i', `color=c=#0b1324:s=1280x720:r=${FPS}`]
    runFfmpeg([
      ...bgArgs,
      '-i', mobileOverlayPng,
      '-ss', videoTrimStart.toFixed(3),
      '-i', rawWebm,
      '-ss', audioStartOffset.toFixed(3),
      '-i', audioMp3,
      '-filter_complex',
      `[0:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720[bg];` +
        `[bg][1:v]overlay=0:0:format=auto[stage];` +
        `[2:v]fps=${FPS},tpad=stop_mode=clone:stop_duration=10,scale=336:648:force_original_aspect_ratio=decrease,pad=336:648:(ow-iw)/2:(oh-ih)/2:color=#020617[phone];` +
        `[stage][phone]overlay=734:34:shortest=1,format=yuv420p[vout];` +
        `[3:a]apad=pad_dur=0.8,atrim=0:${durationSec.toFixed(3)},asetpts=PTS-STARTPTS[aout]`,
      '-map', '[vout]',
      '-map', '[aout]',
      '-t', durationSec.toFixed(3),
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '23',
      '-c:a', 'aac',
      '-ar', '44100',
      '-ac', '2',
      '-b:a', '128k',
      '-movflags', '+faststart',
      outMp4,
    ])
  } else {
    const deskOverlayPng = path.join(CARDS_DIR, `${ch.slug}-${scene.id}-desk-overlay.png`)
    await renderOverlayPng(
      browser,
      buildDesktopFrameOverlayHtml({
        chapterNum: ch.number,
        sceneLabel: scene.label,
        callout: scene.callout,
      }),
      deskOverlayPng,
    )
    runFfmpeg([
      '-ss', videoTrimStart.toFixed(3),
      '-i', rawWebm,
      '-i', deskOverlayPng,
      '-ss', audioStartOffset.toFixed(3),
      '-i', audioMp3,
      '-filter_complex',
      `[0:v]fps=${FPS},tpad=stop_mode=clone:stop_duration=10,scale=1224:648:force_original_aspect_ratio=decrease,pad=1280:720:28+((1224-iw)/2):14+((648-ih)/2):color=#0b1324[framed];` +
        `[framed][1:v]overlay=0:0:format=auto,format=yuv420p[vout];` +
        `[2:a]apad=pad_dur=0.8,atrim=0:${durationSec.toFixed(3)},asetpts=PTS-STARTPTS[aout]`,
      '-map', '[vout]',
      '-map', '[aout]',
      '-t', durationSec.toFixed(3),
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '23',
      '-c:a', 'aac',
      '-ar', '44100',
      '-ac', '2',
      '-b:a', '128k',
      '-movflags', '+faststart',
      outMp4,
    ])
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
