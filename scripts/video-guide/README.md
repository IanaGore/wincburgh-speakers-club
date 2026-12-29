# Member Portal Video Guide Pipeline (Hybrid Studio Edition)

Repeatable local pipeline for generating Winchburgh Speakers Club's 7 bite-sized instructional chapters plus the stitched **Complete Member Tour** (`full-tour`), synced WebVTT closed captions, clickable transcript timestamps, and bespoke poster thumbnails, then uploading them to the private Supabase Storage bucket `portal-guides`.

> **Privacy note:** Recording always runs against clean synthetic `@guide.test` accounts (`Margaret Reid`, `David Grant`, `Priya Nair`) and masks any non-demo rows in the DOM so zero real club member names, emails, or speeches ever appear in rendered videos. All synthetic data is deleted in a `finally` block.

## Prerequisites
- `ffmpeg` and `ffprobe` (`brew install ffmpeg`)
- Isolated **Python 3.12** virtualenv with `kokoro-onnx`, `soundfile`, `google-genai`, and optional `edge-tts`:
  ```bash
  python3.12 -m venv .venv-video-guide
  .venv-video-guide/bin/pip install kokoro-onnx soundfile google-genai edge-tts
  ```
- Kokoro-82M v1.0 fallback model files saved under gitignored `exports/video-guide/models/`:
  ```bash
  mkdir -p exports/video-guide/models
  curl -fsSL -o exports/video-guide/models/kokoro-v1.0.onnx \
    "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx"
  curl -fsSL -o exports/video-guide/models/voices-v1.0.bin \
    "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin"
  ```
- Playwright installed via project dependencies (`npm ci`)
- `.env.local` configured with `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and optionally `GEMINI_API_KEY` (for Gemini TTS narration)

## Studio Visuals, Narration & Audio Bed
- **Nano Banana Editorial Art (`scripts/video-guide/art/`):** 14 cohesive 16:9 illustrations (8 chapter covers/posters, 4 concept-diagram plates for Immunity, ASC Pathways, Privacy Locks, and Offline Sync, plus mobile studio and outro backdrops) animated with smooth 30fps Ken Burns motion.
- **Optional Google Flow (Veo) B-Roll (`scripts/video-guide/broll/`):** Drop any `.mp4` clip matching the naming convention in [`FLOW_VEO_PROMPTS.md`](./FLOW_VEO_PROMPTS.md) to automatically replace the animated cover art behind intro/outro typography.
- **Narration Engine (`"engine": "auto"`):**
  - Uses **Gemini TTS (`gemini-3.8-flash-tts`)** via `client.interactions.create` with `speech_metadata` style annotations (so directions are never spoken aloud) when `GEMINI_API_KEY` is configured with active credits.
  - Beats are **SHA-256 cached** under `exports/video-guide/work/tts-cache/` so unchanged phrases are never re-billed.
  - Falls back cleanly to local **Kokoro-82M (`bf_emma`)** if `GEMINI_API_KEY` is missing or depleted.
  - Pronunciation overrides rewrite terms *only* for synthesis (`Winchburgh` → `Winchborough`, `ASC` → `A S C`) while keeping exact spelling in `.vtt` captions and transcripts.
- **Ambient Music Bed & Chimes:** Original 60s seamless D-major warm pad loop (`ambient-bed.wav`) and soft two-note `chapter-chime.wav` are generated automatically and sidechain-ducked beneath narration (`-16 LUFS` mastered). Drop your own MP3 at `scripts/video-guide/audio-bed/background.mp3` to override.

## Standard Build Steps
1. Build and start the local production server:
   ```bash
   npm run build
   npx next start -p 3100
   ```
2. Generate narration clips, exact beat timestamps, ambient bed, and chimes:
   ```bash
   .venv-video-guide/bin/python scripts/video-guide/generate_audio.py
   ```
3. Record all 7 chapters with beat-synced cursor, click ripples, smooth zoom/pan spotlighting, clean setup trimming, and mobile framing:
   ```bash
   node scripts/video-guide/record_chapters.mjs
   ```
   *(Pass `--only=<slug1,slug2>` to re-record specific chapters while reusing the rest.)*
4. Assemble 30fps motion cards, concept plates, lower-third/side-panel framing, `xfade` crossfades, ducked ambient bed, `full-tour` (`< 50 MB` guard), posters, and upload to Supabase Storage `portal-guides`:
   ```bash
   node scripts/video-guide/assemble_and_upload.mjs
   ```
   *(Pass `--skip-upload` to build locally before uploading.)*

## Swapping in a Human Voiceover Recording
1. Edit the script text in `scripts/video-guide/scripts.json` so transcripts & captions stay accurate.
2. Place per-scene files at `scripts/video-guide/custom-audio/<slug>/<scene-id>.mp3` (or `.wav`).
3. Re-run `generate_audio.py` (auto-detected and loudness-normalized), then `record_chapters.mjs` and `assemble_and_upload.mjs`.
