# Member Portal Video Guide Pipeline

Repeatable local pipeline for generating Winchburgh Speakers Club's 7 bite-sized instructional chapters plus the stitched **Complete Member Tour** (`full-tour`), synced WebVTT closed captions, and poster thumbnails, then uploading them to the private Supabase Storage bucket `portal-guides`.

> **Privacy note:** Recording always runs against freshly seeded synthetic `@guide.test` accounts (`Margaret Reid`, `David Grant`, `Priya Nair`) and masks any non-demo rows in the DOM so zero real club member names, emails, or speeches ever appear in rendered videos. All synthetic data is deleted in a `finally` block.

## Prerequisites
- `ffmpeg` and `ffprobe` (`brew install ffmpeg`)
- Isolated **Python 3.12** virtualenv with `kokoro-onnx`, `soundfile`, and optional `edge-tts` fallback:
  ```bash
  python3.12 -m venv .venv-video-guide
  .venv-video-guide/bin/pip install kokoro-onnx soundfile edge-tts
  ```
- Kokoro-82M v1.0 model files saved under gitignored `exports/video-guide/models/`:
  ```bash
  mkdir -p exports/video-guide/models
  curl -fsSL -o exports/video-guide/models/kokoro-v1.0.onnx \
    "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx"
  curl -fsSL -o exports/video-guide/models/voices-v1.0.bin \
    "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin"
  ```
- Playwright installed via project dependencies (`npm ci`)
- `.env.local` configured with `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`

## Voice Naturalness & Pronunciation Tuning
- Scripts in `scripts/video-guide/scripts.json` use phrase-level `"beats"` with explicit `"pauseAfter"` durations (in seconds) so the voiceover breathes naturally between sentences instead of rushing.
- The `"pronunciations"` dictionary rewrites terms ONLY for speech synthesis — keeping exact spelling in `.vtt` closed captions and portal transcripts:
  - `"Winchburgh": "Winchborough"` → pronounced naturally as in *borough* (`/ˈwɪntʃbʌrə/`).
  - `"ASC": "A S C"` / `"E.E.C.": "E E C"`.
- Default voice is **`bf_emma`** (warm, calm British female voice in Kokoro-82M) at `speed: 0.94`, normalized to `-16 LUFS`.

## Standard Build Steps
1. Build and start the local production server:
   ```bash
   npm run build
   npx next start -p 3100
   ```
2. Generate local Kokoro-82M voiceover clips and exact `.vtt` cues:
   ```bash
   .venv-video-guide/bin/python scripts/video-guide/generate_audio.py
   ```
3. Record all 7 chapters with smooth cursor, highlight rings, and mobile phone frames:
   ```bash
   node scripts/video-guide/record_chapters.mjs
   ```
   *(Pass `--only=<slug1,slug2>` to regenerate/re-record specific chapters while reusing the rest.)*
4. Assemble branded intro/outro cards, mux H.264 MP4s, stitch `full-tour`, export to `exports/video-guide/` (gitignored), update `src/lib/video-guide-durations.json`, and upload to Supabase Storage `portal-guides`:
   ```bash
   node scripts/video-guide/assemble_and_upload.mjs
   ```

## Swapping in a Human Voiceover Recording
To replace the AI narration for a chapter with your own recording:
1. Edit the script text in `scripts/video-guide/scripts.json` so transcripts & captions stay accurate.
2. Place per-scene files at `scripts/video-guide/custom-audio/<slug>/<scene-id>.mp3` (or `.wav`).
3. Re-run `generate_audio.py` (it detects custom audio automatically and normalizes loudness), then re-run `record_chapters.mjs` and `assemble_and_upload.mjs`.
