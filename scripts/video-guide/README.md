# Member Portal Video Guide Pipeline

Repeatable local pipeline for generating Winchburgh Speakers Club's 6 bite-sized instructional chapters plus the stitched **Complete Member Tour** (`full-tour`), synced WebVTT closed captions, and poster thumbnails, then uploading them to the private Supabase Storage bucket `portal-guides`.

> **Privacy note:** Recording always runs against freshly seeded synthetic `@guide.test` accounts (`Margaret Reid`, `David Grant`, `Priya Nair`) and masks any non-demo rows in the DOM so zero real club member names, emails, or speeches ever appear in rendered videos. All synthetic data is deleted in a `finally` block.

## Prerequisites
- `ffmpeg` and `ffprobe` (`brew install ffmpeg`)
- Isolated Python virtualenv with `edge-tts`:
  ```bash
  python3 -m venv .venv-video-guide
  .venv-video-guide/bin/pip install edge-tts
  ```
- Playwright installed via project dependencies (`npm ci`)
- `.env.local` configured with `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`

## Standard Build Steps
1. Build and start the local production server:
   ```bash
   npm run build
   npx next start -p 3100
   ```
2. Generate British neural voiceover (`en-GB-SoniaNeural`) and `.vtt` cues:
   ```bash
   .venv-video-guide/bin/python scripts/video-guide/generate_audio.py
   ```
3. Record all 6 chapters with smooth cursor, highlight rings, and mobile phone frames:
   ```bash
   node scripts/video-guide/record_chapters.mjs
   ```
4. Assemble branded intro/outro cards, mux H.264 MP4s, stitch `full-tour`, export to `exports/video-guide/` (gitignored), update `src/lib/video-guide-durations.json`, and upload to Supabase Storage `portal-guides`:
   ```bash
   node scripts/video-guide/assemble_and_upload.mjs
   ```

## Swapping in a Human Voiceover Recording
To replace the AI narration for a chapter with your own recording:
1. Edit the script text in `scripts/video-guide/scripts.json` so transcripts & captions stay accurate.
2. Place your audio file at `scripts/video-guide/custom-audio/<slug>.mp3` (or `.wav`), or per-scene files at `scripts/video-guide/custom-audio/<slug>/<scene-id>.mp3`.
3. Re-run `generate_audio.py` (it detects custom audio automatically and preserves its duration), then re-run `record_chapters.mjs` and `assemble_and_upload.mjs`.
