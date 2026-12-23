#!/usr/bin/env node
/**
 * Assembles branded Winchburgh Speakers Club intro/outro cards, muxes
 * Playwright WebM scenes (framing mobile scenes in a phone bezel) with TTS
 * audio into compact H.264 MP4s, generates synced WebVTT closed captions &
 * poster thumbnails, stitches `full-tour.mp4` + `full-tour.vtt`, updates
 * `src/lib/video-guide-durations.json`, and uploads all assets to the private
 * Supabase Storage bucket `portal-guides`.
 */

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const EXPORTS_DIR = path.join(ROOT, 'exports', 'video-guide')
const WORK_DIR = path.join(EXPORTS_DIR, 'work')
const CARDS_DIR = path.join(WORK_DIR, 'cards')
const SEGMENTS_DIR = path.join(WORK_DIR, 'segments')
const SPOTCHECK_DIR = '/Users/iangore/.gemini/antigravity/brain/87bbce3b-5549-4d9d-b8aa-41f4a6a94a2e/scratch/video-guide-frames'
const VIDEO_MANIFEST_PATH = path.join(WORK_DIR, 'video-manifest.json')
const DURATIONS_PATH = path.join(ROOT, 'src', 'lib', 'video-guide-durations.json')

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

async function renderCardPng(browser, html, outPath) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  await page.setContent(html, { waitUntil: 'load' })
  await page.screenshot({ path: outPath })
  await ctx.close()
}

function buildIntroHtml({ eyebrow, title, subtitle }) {
  return `<!doctype html>
<html>
<body style="margin:0;width:1280px;height:720px;background:radial-gradient(circle at 80% 15%, rgba(217,160,67,0.22), transparent 45%), radial-gradient(circle at 15% 85%, rgba(45,127,184,0.28), transparent 50%), #0f172a;color:#f8fafc;display:flex;flex-direction:column;justify-content:center;padding:80px 104px;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <div style="font-size:16px;letter-spacing:0.2em;text-transform:uppercase;color:#f5c56b;font-weight:600;margin-bottom:20px;">${escapeHtml(eyebrow)}</div>
  <h1 style="font-family:Georgia,'Source Serif 4',serif;font-weight:500;font-size:60px;line-height:1.1;margin:0 0 22px;max-width:980px;">${escapeHtml(title)}</h1>
  <p style="font-size:24px;line-height:1.45;color:#cbd5e1;margin:0;max-width:820px;">${escapeHtml(subtitle)}</p>
  <div style="position:absolute;bottom:52px;left:104px;font-size:15px;letter-spacing:0.12em;text-transform:uppercase;color:#94a3b8;">Winchburgh Speakers Club · Member Portal Guide</div>
</body>
</html>`
}

function buildOutroHtml() {
  return `<!doctype html>
<html>
<body style="margin:0;width:1280px;height:720px;background:radial-gradient(circle at 20% 20%, rgba(45,127,184,0.24), transparent 50%), #0f172a;color:#f8fafc;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:80px;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <div style="font-size:15px;letter-spacing:0.2em;text-transform:uppercase;color:#f5c56b;font-weight:600;margin-bottom:18px;">Winchburgh Speakers Club</div>
  <h1 style="font-family:Georgia,'Source Serif 4',serif;font-weight:500;font-size:52px;line-height:1.15;margin:0 0 18px;">Thank you for watching</h1>
  <p style="font-size:22px;color:#cbd5e1;margin:0;">Questions? Ask any committee member on club night.</p>
</body>
</html>`
}

function buildMobileBackdropHtml(label) {
  return `<!doctype html>
<html>
<body style="margin:0;width:1280px;height:720px;background:radial-gradient(circle at 25% 50%, rgba(45,127,184,0.22), transparent 50%), #0f172a;color:#f8fafc;position:relative;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <div style="position:absolute;left:76px;top:240px;max-width:300px;">
    <div style="font-size:13px;letter-spacing:0.18em;text-transform:uppercase;color:#f5c56b;font-weight:600;margin-bottom:12px;">On your phone</div>
    <div style="font-family:Georgia,serif;font-size:32px;line-height:1.2;color:#f8fafc;">${escapeHtml(label)}</div>
  </div>
  <!-- Phone frame centered slightly right to balance left label -->
  <div style="position:absolute;left:536px;top:24px;width:368px;height:672px;border-radius:26px;background:#020617;border:4px solid #334155;box-shadow:0 28px 60px rgba(0,0,0,0.55);"></div>
</body>
</html>`
}

function makeSilentCardSegment(pngPath, durationSec, outMp4) {
  runFfmpeg([
    '-loop', '1',
    '-i', pngPath,
    '-f', 'lavfi',
    '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
    '-t', String(durationSec),
    '-vf', 'fps=30,format=yuv420p',
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '23',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-shortest',
    '-movflags', '+faststart',
    outMp4,
  ])
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(VIDEO_MANIFEST_PATH, 'utf8'))
  const browser = await chromium.launch({ headless: true })
  const durationsOut = {}
  const chapterOutputs = []

  try {
    // Render shared outro card
    const outroPng = path.join(CARDS_DIR, 'outro.png')
    await renderCardPng(browser, buildOutroHtml(), outroPng)
    const outroMp4 = path.join(SEGMENTS_DIR, 'outro.mp4')
    makeSilentCardSegment(outroPng, 2.5, outroMp4)

    for (const ch of manifest.chapters) {
      console.log(`\nAssembling ${ch.slug}...`)
      const chSegDir = path.join(SEGMENTS_DIR, ch.slug)
      fs.mkdirSync(chSegDir, { recursive: true })

      const introPng = path.join(CARDS_DIR, `${ch.slug}-intro.png`)
      await renderCardPng(
        browser,
        buildIntroHtml({
          eyebrow: `Chapter ${ch.number}`,
          title: ch.title,
          subtitle: ch.subtitle,
        }),
        introPng,
      )
      const introMp4 = path.join(chSegDir, 'intro.mp4')
      const INTRO_DUR = 3.0
      makeSilentCardSegment(introPng, INTRO_DUR, introMp4)

      const segmentFiles = [introMp4]
      const chapterCues = []
      let offset = INTRO_DUR

      for (const scene of ch.scenes) {
        const rawWebm = path.join(ROOT, scene.videoPath)
        const audioMp3 = path.join(ROOT, scene.audioPath)
        const audioDur = ffprobeDuration(audioMp3)
        const targetDur = audioDur + 0.45
        const segMp4 = path.join(chSegDir, `${scene.id}.mp4`)

        if (scene.viewport === 'mobile') {
          const backdropPng = path.join(CARDS_DIR, `${ch.slug}-${scene.id}-bg.png`)
          await renderCardPng(browser, buildMobileBackdropHtml(scene.label), backdropPng)
          runFfmpeg([
            '-loop', '1',
            '-i', backdropPng,
            '-i', rawWebm,
            '-i', audioMp3,
            '-filter_complex',
            `[1:v]fps=30,scale=336:644:force_original_aspect_ratio=decrease,pad=336:644:(ow-iw)/2:(oh-ih)/2:color=#0f172a[phone];[0:v][phone]overlay=552:38:shortest=1,format=yuv420p[vout];[2:a]apad=pad_dur=0.5[aout]`,
            '-map', '[vout]',
            '-map', '[aout]',
            '-t', String(targetDur.toFixed(3)),
            '-c:v', 'libx264',
            '-preset', 'medium',
            '-crf', '24',
            '-c:a', 'aac',
            '-ar', '44100',
            '-ac', '2',
            '-b:a', '128k',
            '-movflags', '+faststart',
            segMp4,
          ])
        } else {
          runFfmpeg([
            '-i', rawWebm,
            '-i', audioMp3,
            '-filter_complex',
            `[0:v]fps=30,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=#0f172a,format=yuv420p[vout];[1:a]apad=pad_dur=0.5[aout]`,
            '-map', '[vout]',
            '-map', '[aout]',
            '-t', String(targetDur.toFixed(3)),
            '-c:v', 'libx264',
            '-preset', 'medium',
            '-crf', '24',
            '-c:a', 'aac',
            '-ar', '44100',
            '-ac', '2',
            '-b:a', '128k',
            '-movflags', '+faststart',
            segMp4,
          ])
        }

        const segActualDur = ffprobeDuration(segMp4)
        for (const cue of scene.cues || []) {
          chapterCues.push({
            start: offset + cue.start,
            end: Math.min(offset + segActualDur, offset + cue.end),
            text: cue.text,
          })
        }
        segmentFiles.push(segMp4)
        offset += segActualDur
      }

      segmentFiles.push(outroMp4)

      const concatListPath = path.join(chSegDir, 'concat.txt')
      fs.writeFileSync(
        concatListPath,
        segmentFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'),
        'utf8',
      )

      const chMp4 = path.join(EXPORTS_DIR, `${ch.slug}.mp4`)
      const chVtt = path.join(EXPORTS_DIR, `${ch.slug}.vtt`)
      const chPoster = path.join(EXPORTS_DIR, `${ch.slug}.jpg`)

      runFfmpeg([
        '-f', 'concat',
        '-safe', '0',
        '-i', concatListPath,
        '-c', 'copy',
        '-movflags', '+faststart',
        chMp4,
      ])

      writeVtt(chapterCues, chVtt)
      // Poster thumbnail from the crisp intro card
      runFfmpeg(['-i', introPng, '-q:v', '3', chPoster])

      // Extract spot-check frames
      runFfmpeg(['-ss', '1.0', '-i', chMp4, '-frames:v', '1', '-q:v', '3', path.join(SPOTCHECK_DIR, `${ch.slug}-intro.jpg`)])
      runFfmpeg(['-ss', String(Math.min(offset - 1, INTRO_DUR + 4.0).toFixed(1)), '-i', chMp4, '-frames:v', '1', '-q:v', '3', path.join(SPOTCHECK_DIR, `${ch.slug}-mid.jpg`)])
      const mobileScene = ch.scenes.find((s) => s.viewport === 'mobile')
      if (mobileScene) {
        const mobDur = ffprobeDuration(chMp4)
        runFfmpeg(['-ss', String(Math.max(INTRO_DUR + 1, mobDur - 12).toFixed(1)), '-i', chMp4, '-frames:v', '1', '-q:v', '3', path.join(SPOTCHECK_DIR, `${ch.slug}-mobile.jpg`)])
      }

      const finalDur = ffprobeDuration(chMp4)
      const sizeMb = (fs.statSync(chMp4).size / (1024 * 1024)).toFixed(2)
      durationsOut[ch.slug] = formatDurationLabel(finalDur)
      console.log(`  ✓ ${ch.slug}.mp4 (${durationsOut[ch.slug]}, ${sizeMb} MB)`)

      chapterOutputs.push({
        slug: ch.slug,
        mp4: chMp4,
        vtt: chVtt,
        poster: chPoster,
        duration: finalDur,
        cues: chapterCues,
        segmentFilesNoOutro: segmentFiles.slice(0, -1),
      })
    }

    // Stitch full-tour (intro + all 6 chapter intros/scenes + single outro)
    console.log('\nStitching full-tour...')
    const tourIntroPng = path.join(CARDS_DIR, 'full-tour-intro.png')
    await renderCardPng(
      browser,
      buildIntroHtml({
        eyebrow: 'Complete Member Tour',
        title: 'Your Winchburgh Speakers Club Portal',
        subtitle: 'Seven calm, bite-sized chapters from signing in to installing the phone app',
      }),
      tourIntroPng,
    )
    const tourIntroMp4 = path.join(SEGMENTS_DIR, 'full-tour-intro.mp4')
    const TOUR_INTRO_DUR = 3.0
    makeSilentCardSegment(tourIntroPng, TOUR_INTRO_DUR, tourIntroMp4)

    const tourSegments = [tourIntroMp4]
    const tourCues = []
    let tourOffset = TOUR_INTRO_DUR

    for (const co of chapterOutputs) {
      for (const seg of co.segmentFilesNoOutro) {
        tourSegments.push(seg)
      }
      for (const cue of co.cues) {
        tourCues.push({
          start: tourOffset + cue.start,
          end: tourOffset + cue.end,
          text: cue.text,
        })
      }
      // Subtract outro length from chapter duration since we skip intermediate outros
      const chBodyDur = co.duration - 2.5
      tourOffset += chBodyDur
    }
    tourSegments.push(outroMp4)

    const tourConcatPath = path.join(SEGMENTS_DIR, 'full-tour-concat.txt')
    fs.writeFileSync(
      tourConcatPath,
      tourSegments.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'),
      'utf8',
    )

    const tourMp4 = path.join(EXPORTS_DIR, 'full-tour.mp4')
    const tourVtt = path.join(EXPORTS_DIR, 'full-tour.vtt')
    const tourPoster = path.join(EXPORTS_DIR, 'full-tour.jpg')

    runFfmpeg([
      '-f', 'concat',
      '-safe', '0',
      '-i', tourConcatPath,
      '-c', 'copy',
      '-movflags', '+faststart',
      tourMp4,
    ])
    writeVtt(tourCues, tourVtt)
    runFfmpeg(['-i', tourIntroPng, '-q:v', '3', tourPoster])

    const tourDur = ffprobeDuration(tourMp4)
    const tourSizeMb = (fs.statSync(tourMp4).size / (1024 * 1024)).toFixed(2)
    durationsOut['full-tour'] = formatDurationLabel(tourDur)
    console.log(`  ✓ full-tour.mp4 (${durationsOut['full-tour']}, ${tourSizeMb} MB)`)

    // Guard against Supabase Storage 50 MB limit
    if (fs.statSync(tourMp4).size > 50 * 1024 * 1024) {
      throw new Error(`full-tour.mp4 exceeds 50 MB (${tourSizeMb} MB). Raise CRF before uploading.`)
    }

    fs.writeFileSync(DURATIONS_PATH, JSON.stringify(durationsOut, null, 2) + '\n', 'utf8')
    console.log(`Updated ${DURATIONS_PATH}`)

    // Upload all 7 videos, captions, and posters to private bucket `portal-guides`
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

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
