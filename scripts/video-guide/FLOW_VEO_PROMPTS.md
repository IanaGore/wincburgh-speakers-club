# Google Flow (Veo) B-Roll Prompt Pack

Optional upgrade for Winchburgh Speakers Club Member Portal Video Guides.
Your Google AI Pro subscription includes monthly **Flow credits** (~1,000/month), which easily covers 5–8 short ambient 16:9 Veo clips.

When you drop any `.mp4` clip into `scripts/video-guide/broll/`, `assemble_and_upload.mjs` automatically swaps the animated Nano Banana Ken Burns cover behind the intro/outro typography for that live Veo motion background — keeping all text crisp and razor-sharp.

## Drop-In Naming Convention

| Filename in `scripts/video-guide/broll/` | Used for |
| --- | --- |
| `full-tour-intro.mp4` | Complete Member Tour opening card (falls back to `default-intro.mp4`, then `art/cover-full-tour.jpg`) |
| `01-logging-in-and-profile-intro.mp4` | Chapter 1 opening card |
| `02-dashboard-volunteering-immunity-intro.mp4` | Chapter 2 opening card |
| `03-asc-pathways-and-logging-speeches-intro.mp4` | Chapter 3 opening card |
| `04-private-speech-uploads-and-paper-slips-intro.mp4` | Chapter 4 opening card |
| `05-giving-and-reading-private-feedback-intro.mp4` | Chapter 5 opening card |
| `06-role-guides-and-resources-intro.mp4` | Chapter 6 opening card |
| `07-installing-and-using-the-phone-app-intro.mp4` | Chapter 7 opening card |
| `default-intro.mp4` | Fallback Veo background for any chapter without its own clip |
| `outro.mp4` | Closing card background for all chapters & `full-tour` |

> **Format tip:** Export **16:9 landscape, 720p or 1080p, 4–8 seconds, MP4** (audio is automatically stripped and replaced with our ducked ambient bed and gentle chime).

## 5 Ready-to-Paste Prompts (16:9, No Text, No Close-Up Faces)

### 1. `full-tour-intro.mp4` (and great as `default-intro.mp4`)
> Slow cinematic dolly drift toward a warm wooden lectern in a welcoming Scottish community hall at twilight. Soft golden sunrise-amber spotlight illuminating the oak podium, deep midnight-navy and loch-blue evening light through tall windows, subtle floating dust motes in warm light beams, calm painterly atmosphere, shallow depth of field. Strictly no text, no logos, no words, no people close-ups.

### 2. `01-logging-in-and-profile-intro.mp4`
> Gentle slow pan across a dark-navy wooden desk beside a warm brass lamp. An open cream oat-paper notebook, a fountain pen, and a small warm ceramic teacup emitting faint steam in soft sunrise-amber lamplight, subtle kingfisher-teal shadows. Quiet, welcoming evening preparation mood, cinematic macro focus. Strictly no text, no letters, no faces.

### 3. `03-asc-pathways-and-logging-speeches-intro.mp4`
> Slow smooth upward glide along warm architectural timber-and-stone steps bathed in layered loch-blue, kingfisher-teal, and soft sunrise-amber light inside a serene modern Scottish hall. Subtle light rays leading toward a softly lit stage horizon, calm and inspiring atmosphere, shallow depth of field. Strictly no text, no numbers, no people.

### 4. `06-role-guides-and-resources-intro.mp4`
> Gentle drifting overhead close-up of a classic brass stopwatch resting beside neatly aligned cream cue cards and a polished wooden gavel on a deep-navy baize table. Warm amber evening desk lighting with subtle dust particles and calm shadows. Refined editorial cinematography, slow graceful motion. Strictly no text, no readable words, no hands or faces.

### 5. `outro.mp4`
> Serene ultra-slow aerial drift over soft rolling Scottish hills at calm twilight. Deep midnight-navy sky melting into gentle loch blue and a warm sunrise-amber horizon glow, peaceful and reflective closing mood, silky cinematic lighting. Strictly no text, no buildings, no people.

## Re-Running After Dropping Clips
```bash
node scripts/video-guide/assemble_and_upload.mjs
```
No re-recording or TTS re-synthesis needed — assembly automatically picks up any clips in `scripts/video-guide/broll/`.
