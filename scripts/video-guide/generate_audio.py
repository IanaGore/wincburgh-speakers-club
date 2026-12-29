#!/usr/bin/env python3
"""
Generate warm, natural British voiceover clips for Winchburgh Speakers Club
member portal video guides with:
  1. Gemini TTS (`gemini-3.8-flash-tts` via `client.interactions.create` on v1beta
     with `speech_metadata` style annotations so stage directions are NEVER read
     aloud, plus fallback to `gemini-2.5-flash-preview-tts` / `gemini-2.5-pro-preview-tts`).
  2. SHA-256 beat caching under `exports/video-guide/work/tts-cache/` so unchanged
     beats never re-call the API.
  3. Automatic graceful fallback to local Kokoro-82M (`bf_emma`) if `GEMINI_API_KEY`
     is missing, credits are depleted (HTTP 402), or API calls fail.
  4. Custom human audio drop-ins under
     `scripts/video-guide/custom-audio/<slug>/<scene-id>.(mp3|wav)`.
  5. Original royalty-free ambient music bed (`ambient-bed.wav`, 60s seamless D-major
     warm pad loop) and soft two-note `chapter-chime.wav` under
     `exports/video-guide/work/audio-bed/` (overridable via
     `scripts/video-guide/audio-bed/background.mp3`).
  6. Exact per-beat `start` / `end` timestamps in `audio-manifest.json` so Playwright
     can choreograph cursor moves, clicks, and camera zoom directly to narration.
"""

import asyncio
import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import wave
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]
ENV_LOCAL_PATH = ROOT / ".env.local"
SCRIPTS_PATH = Path(__file__).resolve().parent / "scripts.json"
CUSTOM_AUDIO_DIR = Path(__file__).resolve().parent / "custom-audio"
USER_BED_OVERRIDE = Path(__file__).resolve().parent / "audio-bed" / "background.mp3"
EXPORTS_DIR = ROOT / "exports" / "video-guide"
MODELS_DIR = EXPORTS_DIR / "models"
WORK_DIR = EXPORTS_DIR / "work"
AUDIO_DIR = WORK_DIR / "audio"
AUDIO_BED_DIR = WORK_DIR / "audio-bed"
TTS_CACHE_DIR = WORK_DIR / "tts-cache"
AUDIO_MANIFEST_PATH = WORK_DIR / "audio-manifest.json"
TRANSCRIPTS_PATH = ROOT / "src" / "lib" / "video-guide-transcripts.json"

TARGET_SR = 24000


def load_env_local_var(name: str) -> str | None:
    """Read an environment variable from shell env or `.env.local` without logging it."""
    val = os.environ.get(name)
    if val and val.strip():
        return val.strip()
    if ENV_LOCAL_PATH.exists():
        for line in ENV_LOCAL_PATH.read_text(encoding="utf-8").splitlines():
            m = re.match(rf"^\s*{re.escape(name)}\s*=\s*(.*)\s*$", line)
            if not m:
                continue
            raw = m.group(1).strip()
            if (raw.startswith('"') and raw.endswith('"')) or (
                raw.startswith("'") and raw.endswith("'")
            ):
                raw = raw[1:-1]
            if raw:
                return raw
    return None


def ffprobe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def apply_pronunciations(text: str, pronunciations: dict[str, str]) -> str:
    spoken = text
    for term, replacement in pronunciations.items():
        pattern = re.escape(term)
        if term[0].isalnum() and term[-1].isalnum():
            pattern = rf"\b{pattern}\b"
        spoken = re.sub(pattern, replacement, spoken)
    return spoken


def trim_and_fade(
    samples: np.ndarray,
    sr: int,
    thresh: float = 0.008,
    pad_s: float = 0.055,
    fade_s: float = 0.015,
) -> np.ndarray:
    arr = np.asarray(samples, dtype=np.float32)
    if arr.ndim > 1:
        arr = arr.mean(axis=1)
    idx = np.where(np.abs(arr) > thresh)[0]
    if len(idx) == 0:
        return arr
    pad = int(sr * pad_s)
    start = max(0, int(idx[0]) - pad)
    end = min(len(arr), int(idx[-1]) + pad)
    trimmed = arr[start:end].copy()
    fade_n = min(int(sr * fade_s), max(0, len(trimmed) // 4))
    if fade_n > 0:
        trimmed[:fade_n] *= np.linspace(0.0, 1.0, fade_n, dtype=np.float32)
        trimmed[-fade_n:] *= np.linspace(1.0, 0.0, fade_n, dtype=np.float32)
    return trimmed


def build_proportional_cues(text: str, duration: float) -> list[dict]:
    parts: list[str] = []
    buf = ""
    for ch in text:
        buf += ch
        if ch in ".!?" and buf.strip():
            parts.append(buf.strip())
            buf = ""
    if buf.strip():
        parts.append(buf.strip())
    sentences = parts or [text.strip()]
    weights = [max(len(s), 1) for s in sentences]
    total = sum(weights)
    cues: list[dict] = []
    cursor = 0.0
    for s, w in zip(sentences, weights):
        seg = duration * (w / total)
        cues.append({"start": round(cursor, 3), "end": round(cursor + seg, 3), "text": s})
        cursor += seg
    return cues


def normalize_beats(scene: dict) -> list[dict]:
    if "beats" in scene and isinstance(scene["beats"], list) and scene["beats"]:
        return scene["beats"]
    raw_text = str(scene.get("narration", "")).strip()
    parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+", raw_text) if p.strip()]
    return [{"text": p, "pauseAfter": 0.55} for p in parts]


def encode_loudnorm_mp3(wav_path: Path, mp3_path: Path) -> None:
    subprocess.check_call(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(wav_path),
            "-af",
            "highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=11",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            str(mp3_path),
        ]
    )


def cache_key_for_beat(engine: str, model: str, voice: str, style: str, spoken: str) -> str:
    payload = json.dumps(
        {
            "engine": engine,
            "model": model,
            "voice": voice,
            "style": style,
            "spoken": spoken,
        },
        sort_keys=True,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def write_wav_bytes(raw_bytes: bytes, dest_wav: Path, default_sr: int = TARGET_SR) -> None:
    """Save either a complete WAV container or raw 16-bit mono PCM bytes."""
    if raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WAVE":
        dest_wav.write_bytes(raw_bytes)
    else:
        with wave.open(str(dest_wav), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(default_sr)
            wf.writeframes(raw_bytes)


def probe_gemini_tts(api_key: str, data: dict) -> tuple[str | None, str | None, str | None]:
    """
    Probe Gemini TTS models/voices once before synthesizing all beats.
    Returns (working_model, working_voice, api_mode) or (None, None, reason).
    """
    try:
        from google import genai
        from google.genai import types
    except ImportError:
        return None, None, "google-genai not installed in .venv-video-guide"

    primary_model = data.get("geminiModel", "gemini-3.8-flash-tts")
    fallback_models = list(data.get("geminiFallbackModels", []))
    model_candidates = [primary_model] + [m for m in fallback_models if m != primary_model]

    primary_voice = data.get("geminiVoice", "Sulafat")
    fallback_voices = list(data.get("geminiFallbackVoices", ["Aoede", "Kore"]))
    voice_candidates = [primary_voice] + [v for v in fallback_voices if v != primary_voice]

    client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
    sample_text = "Welcome."
    last_err = ""

    for model in model_candidates:
        for voice in voice_candidates:
            # 1) Try modern Interactions API (used by gemini-3.8-flash-tts)
            try:
                interaction = client.interactions.create(
                    model=model,
                    input=[
                        {
                            "type": "user_input",
                            "content": [
                                {
                                    "type": "text",
                                    "text": sample_text,
                                    "annotations": [
                                        {
                                            "type": "speech_metadata",
                                            "style": "warm, calm, welcoming",
                                        }
                                    ],
                                }
                            ],
                        }
                    ],
                    response_format={"type": "audio"},
                    generation_config={"speech_config": [{"voice": voice}]},
                )
                if getattr(interaction, "output_audio", None) and interaction.output_audio.data:
                    return model, voice, "interactions"
            except Exception as exc:
                msg = str(exc)
                last_err = msg
                # Hard stop on billing / auth depletion — retrying more voices won't help
                if "402" in msg or "payment_required" in msg.lower() or "credits are depleted" in msg.lower():
                    return None, None, f"Gemini API billing/credits required (HTTP 402): {msg[:180]}"
                if "401" in msg or "api_key_invalid" in msg.lower():
                    return None, None, f"Gemini API key invalid (HTTP 401): {msg[:180]}"
                # If model not found on interactions, break inner voice loop to try generate_content / next model
                if "404" in msg or "not found" in msg.lower() or "not supported" in msg.lower():
                    break

            # 2) Try classic generate_content TTS (used by gemini-2.5-*-preview-tts)
            try:
                resp = client.models.generate_content(
                    model=model,
                    contents=sample_text,
                    config=types.GenerateContentConfig(
                        response_modalities=["AUDIO"],
                        speech_config=types.SpeechConfig(
                            voice_config=types.VoiceConfig(
                                prebuilt_voice_config=types.PrebuiltVoiceConfig(
                                    voice_name=voice
                                )
                            )
                        ),
                    ),
                )
                parts = [
                    p
                    for c in (resp.candidates or [])
                    for p in (c.content.parts or [])
                    if getattr(p, "inline_data", None) and p.inline_data.data
                ]
                if parts:
                    return model, voice, "generate_content"
            except Exception as exc:
                msg = str(exc)
                last_err = msg
                if "402" in msg or "payment_required" in msg.lower() or "credits are depleted" in msg.lower():
                    return None, None, f"Gemini API billing/credits required (HTTP 402): {msg[:180]}"
                if "404" in msg or "not found" in msg.lower():
                    break

    return None, None, last_err[:240] or "No Gemini TTS model/voice responded"


def fetch_gemini_beat_wav(
    client,
    model: str,
    voice: str,
    api_mode: str,
    style_prompt: str,
    spoken_text: str,
    cache_wav: Path,
) -> Path:
    if cache_wav.exists() and cache_wav.stat().st_size > 200:
        return cache_wav

    TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    from google.genai import types

    last_err: Exception | None = None
    for attempt in range(4):
        try:
            if api_mode == "interactions":
                interaction = client.interactions.create(
                    model=model,
                    input=[
                        {
                            "type": "user_input",
                            "content": [
                                {
                                    "type": "text",
                                    "text": spoken_text,
                                    "annotations": [
                                        {
                                            "type": "speech_metadata",
                                            "style": style_prompt,
                                        }
                                    ],
                                }
                            ],
                        }
                    ],
                    response_format={"type": "audio"},
                    generation_config={"speech_config": [{"voice": voice}]},
                )
                raw_data = interaction.output_audio.data
            else:
                # For classic 2.5 preview TTS, send verbatim text only so directions are never read aloud
                resp = client.models.generate_content(
                    model=model,
                    contents=spoken_text,
                    config=types.GenerateContentConfig(
                        response_modalities=["AUDIO"],
                        speech_config=types.SpeechConfig(
                            voice_config=types.VoiceConfig(
                                prebuilt_voice_config=types.PrebuiltVoiceConfig(
                                    voice_name=voice
                                )
                            )
                        ),
                    ),
                )
                raw_data = next(
                    p.inline_data.data
                    for c in (resp.candidates or [])
                    for p in (c.content.parts or [])
                    if getattr(p, "inline_data", None) and p.inline_data.data
                )

            raw_bytes = base64.b64decode(raw_data) if isinstance(raw_data, str) else raw_data
            write_wav_bytes(raw_bytes, cache_wav, default_sr=TARGET_SR)
            return cache_wav
        except Exception as exc:
            last_err = exc
            msg = str(exc)
            if "429" in msg or "503" in msg or "resource_exhausted" in msg.lower():
                wait_s = 2.0 * (2 ** attempt)
                print(f"    [retry {attempt + 1}] rate/capacity limit, waiting {wait_s:.0f}s...")
                time.sleep(wait_s)
                continue
            raise
    raise RuntimeError(f"Gemini TTS failed after retries: {last_err}")


def synthesize_scene_gemini(
    client,
    model: str,
    voice: str,
    api_mode: str,
    style_prompt: str,
    beats: list[dict],
    lead_in_pause: float,
    tail_pause: float,
    pronunciations: dict[str, str],
    out_mp3: Path,
) -> tuple[float, list[dict]]:
    sr = TARGET_SR
    chunks: list[np.ndarray] = [np.zeros(int(sr * lead_in_pause), dtype=np.float32)]
    cursor = lead_in_pause
    cues: list[dict] = []

    for i, beat in enumerate(beats):
        display_text = beat["text"].strip()
        spoken_text = apply_pronunciations(display_text, pronunciations)
        pause_after = float(beat.get("pauseAfter", 0.55))
        if i == len(beats) - 1:
            pause_after = max(tail_pause, pause_after * 0.65)

        ck = cache_key_for_beat("gemini", model, voice, style_prompt, spoken_text)
        cache_wav = TTS_CACHE_DIR / f"{ck}.wav"
        fetch_gemini_beat_wav(
            client=client,
            model=model,
            voice=voice,
            api_mode=api_mode,
            style_prompt=style_prompt,
            spoken_text=spoken_text,
            cache_wav=cache_wav,
        )

        raw_samples, file_sr = sf.read(str(cache_wav), dtype="float32")
        if file_sr != sr:
            # Resample cleanly via ffmpeg
            tmp_rs = cache_wav.with_suffix(".rs.wav")
            subprocess.check_call(
                [
                    "ffmpeg",
                    "-y",
                    "-loglevel",
                    "error",
                    "-i",
                    str(cache_wav),
                    "-ar",
                    str(sr),
                    "-ac",
                    "1",
                    str(tmp_rs),
                ]
            )
            raw_samples, _ = sf.read(str(tmp_rs), dtype="float32")
            tmp_rs.unlink(missing_ok=True)

        trimmed = trim_and_fade(raw_samples, sr)
        beat_dur = len(trimmed) / sr

        cues.append(
            {
                "start": round(cursor, 3),
                "end": round(cursor + beat_dur, 3),
                "text": display_text,
            }
        )
        chunks.append(trimmed)
        chunks.append(np.zeros(int(sr * pause_after), dtype=np.float32))
        cursor += beat_dur + pause_after

    full_audio = np.concatenate(chunks)
    tmp_wav = out_mp3.with_suffix(".wav")
    sf.write(str(tmp_wav), full_audio, sr)
    encode_loudnorm_mp3(tmp_wav, out_mp3)
    tmp_wav.unlink(missing_ok=True)
    return ffprobe_duration(out_mp3), cues


def synthesize_scene_kokoro(
    kokoro,
    beats: list[dict],
    voice: str,
    lang: str,
    speed: float,
    lead_in_pause: float,
    tail_pause: float,
    pronunciations: dict[str, str],
    out_mp3: Path,
) -> tuple[float, list[dict]]:
    sr = TARGET_SR
    chunks: list[np.ndarray] = [np.zeros(int(sr * lead_in_pause), dtype=np.float32)]
    cursor = lead_in_pause
    cues: list[dict] = []

    for i, beat in enumerate(beats):
        display_text = beat["text"].strip()
        spoken_text = apply_pronunciations(display_text, pronunciations)
        pause_after = float(beat.get("pauseAfter", 0.55))
        if i == len(beats) - 1:
            pause_after = max(tail_pause, pause_after * 0.65)

        ck = cache_key_for_beat("kokoro", f"kokoro-v1.0-{speed}", voice, lang, spoken_text)
        cache_wav = TTS_CACHE_DIR / f"{ck}.wav"
        if cache_wav.exists() and cache_wav.stat().st_size > 200:
            raw_samples, sr = sf.read(str(cache_wav), dtype="float32")
        else:
            TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
            raw_samples, sr = kokoro.create(spoken_text, voice=voice, speed=speed, lang=lang)
            sf.write(str(cache_wav), raw_samples, sr)

        trimmed = trim_and_fade(raw_samples, sr)
        beat_dur = len(trimmed) / sr

        cues.append(
            {
                "start": round(cursor, 3),
                "end": round(cursor + beat_dur, 3),
                "text": display_text,
            }
        )
        chunks.append(trimmed)
        chunks.append(np.zeros(int(sr * pause_after), dtype=np.float32))
        cursor += beat_dur + pause_after

    full_audio = np.concatenate(chunks)
    tmp_wav = out_mp3.with_suffix(".wav")
    sf.write(str(tmp_wav), full_audio, sr)
    encode_loudnorm_mp3(tmp_wav, out_mp3)
    tmp_wav.unlink(missing_ok=True)

    return ffprobe_duration(out_mp3), cues


def generate_ambient_audio_assets() -> None:
    """
    Synthesize two gentle, original, royalty-free sound-design assets:
      - ambient-bed.wav: 60s seamless loopable warm D-major acoustic pad progression
      - chapter-chime.wav: Soft warm two-note harp/bell chime (D5 -> A5, 1.4s decay)
    """
    AUDIO_BED_DIR.mkdir(parents=True, exist_ok=True)
    bed_path = AUDIO_BED_DIR / "ambient-bed.wav"
    chime_path = AUDIO_BED_DIR / "chapter-chime.wav"

    sr = 44100

    # 1) Warm seamless 60s ambient pad loop (8 bars x 7.5s = 60.0s in D major)
    if USER_BED_OVERRIDE.exists():
        subprocess.check_call(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                str(USER_BED_OVERRIDE),
                "-ar",
                str(sr),
                "-ac",
                "2",
                str(bed_path),
            ]
        )
        print(f"Using custom ambient bed override -> {USER_BED_OVERRIDE}")
    else:
        dur = 60.0
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False, dtype=np.float64)
        # Warm, calm chord voicings (Hz): Dmaj9 -> Bm7 -> Gmaj9 -> Asus4/A -> Dmaj7 -> F#m7 -> Em9 -> A9sus4
        chords = [
            [146.83, 220.00, 277.18, 329.63, 369.99],  # Dmaj9
            [123.47, 185.00, 220.00, 293.66, 329.63],  # Bm7(11)
            [98.00, 146.83, 185.00, 220.00, 293.66],   # Gmaj9
            [110.00, 164.81, 220.00, 246.94, 293.66],  # A9sus4
            [146.83, 220.00, 277.18, 369.99, 440.00],  # Dmaj7
            [92.50, 138.59, 164.81, 220.00, 277.18],   # F#m7
            [164.81, 246.94, 293.66, 369.99, 392.00],  # Em9
            [110.00, 164.81, 196.00, 246.94, 329.63],  # A11
        ]
        bar_dur = dur / len(chords)
        left = np.zeros(n, dtype=np.float64)
        right = np.zeros(n, dtype=np.float64)

        def chord_envelope(local_t: np.ndarray, length: float) -> np.ndarray:
            attack = 1.6
            release = 1.8
            env = np.ones_like(local_t)
            a_mask = local_t < attack
            r_mask = local_t > (length - release)
            env[a_mask] = 0.5 - 0.5 * np.cos(np.pi * local_t[a_mask] / attack)
            env[r_mask] = 0.5 + 0.5 * np.cos(np.pi * (local_t[r_mask] - (length - release)) / release)
            return env

        overlap = 1.8
        for idx, freqs in enumerate(chords):
            start_s = idx * bar_dur
            seg_len = bar_dur + overlap
            seg_n = int(sr * seg_len)
            lt = np.linspace(0.0, seg_len, seg_n, endpoint=False, dtype=np.float64)
            env = chord_envelope(lt, seg_len)
            pad_l = np.zeros(seg_n, dtype=np.float64)
            pad_r = np.zeros(seg_n, dtype=np.float64)

            for v_idx, f in enumerate(freqs):
                # Subtle chorus detune & gentle LFO warmth
                det_l = 1.0 - 0.0018 - 0.0005 * v_idx
                det_r = 1.0 + 0.0018 + 0.0004 * v_idx
                lfo = 0.88 + 0.12 * np.sin(2 * np.pi * (0.14 + 0.03 * v_idx) * lt + idx)
                tone_l = (
                    0.72 * np.sin(2 * np.pi * f * det_l * lt)
                    + 0.20 * np.sin(2 * np.pi * 2 * f * det_l * lt)
                    + 0.08 * np.sin(2 * np.pi * 0.5 * f * lt)
                ) * lfo
                tone_r = (
                    0.72 * np.sin(2 * np.pi * f * det_r * lt + 0.3)
                    + 0.20 * np.sin(2 * np.pi * 2 * f * det_r * lt + 0.2)
                    + 0.08 * np.sin(2 * np.pi * 0.5 * f * lt)
                ) * lfo
                # Gentle soft piano-like shimmer pluck near chord onset
                pluck_t = np.maximum(0.0, lt - 0.25 * v_idx)
                pluck_env = np.where(lt >= 0.25 * v_idx, np.exp(-pluck_t * 1.15), 0.0)
                pluck = 0.11 * pluck_env * np.sin(2 * np.pi * f * 2.0 * pluck_t)
                weight = 1.0 / (len(freqs) * (1.0 + 0.12 * v_idx))
                pad_l += weight * (tone_l + pluck * (0.8 if v_idx % 2 == 0 else 0.5))
                pad_r += weight * (tone_r + pluck * (0.5 if v_idx % 2 == 0 else 0.8))

            # Circular wrap add so loop seam is mathematically seamless
            start_i = int(start_s * sr)
            idx_arr = (start_i + np.arange(seg_n)) % n
            left[idx_arr] += pad_l * env
            right[idx_arr] += pad_r * env

        # Gentle breathing low-shelf warmth & peak normalize to -14 dB (FFmpeg controls mix level)
        stereo = np.stack([left, right], axis=1)
        rms = float(np.sqrt(np.mean(stereo ** 2)) + 1e-9)
        target_rms = 0.08  # gentle ~ -22 dBFS baseline
        stereo = np.clip(stereo * (target_rms / rms), -0.9, 0.9).astype(np.float32)

        tmp_bed = bed_path.with_suffix(".raw.wav")
        sf.write(str(tmp_bed), stereo, sr)
        subprocess.check_call(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                str(tmp_bed),
                "-af",
                "lowpass=f=1850,highpass=f=65",
                str(bed_path),
            ]
        )
        tmp_bed.unlink(missing_ok=True)
        print(f"Generated seamless ambient bed -> {bed_path} (60.0s)")

    # 2) Soft warm two-note chapter chime (D5 -> A5, 1.5s gentle bell/harp decay)
    chime_dur = 1.6
    cn = int(sr * chime_dur)
    ct = np.linspace(0.0, chime_dur, cn, endpoint=False, dtype=np.float64)

    def soft_bell(time_arr: np.ndarray, onset: float, freq: float, decay: float, amp: float) -> np.ndarray:
        dt = time_arr - onset
        active = dt >= 0.0
        out = np.zeros_like(time_arr)
        d = dt[active]
        attack = 1.0 - np.exp(-d * 180.0)
        env = attack * np.exp(-d * decay)
        out[active] = amp * env * (
            0.78 * np.sin(2 * np.pi * freq * d)
            + 0.16 * np.sin(2 * np.pi * freq * 2.0 * d) * np.exp(-d * 2.2)
            + 0.06 * np.sin(2 * np.pi * freq * 3.0 * d) * np.exp(-d * 4.0)
        )
        return out

    note1 = soft_bell(ct, 0.0, 587.33, 2.9, 0.24)   # D5
    note2 = soft_bell(ct, 0.16, 880.00, 2.6, 0.18)  # A5
    note3 = soft_bell(ct, 0.30, 1174.66, 3.2, 0.07) # D6 shimmer
    ch_l = note1 * 0.95 + note2 * 0.72 + note3 * 0.65
    ch_r = note1 * 0.75 + note2 * 0.95 + note3 * 0.85
    chime = np.stack([ch_l, ch_r], axis=1).astype(np.float32)
    sf.write(str(chime_path), chime, sr)
    print(f"Generated chapter chime        -> {chime_path} ({chime_dur:.1f}s)")


async def main() -> None:
    if not shutil.which("ffprobe") or not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg and ffprobe are required (brew install ffmpeg).")

    data = json.loads(SCRIPTS_PATH.read_text(encoding="utf-8"))
    configured_engine = data.get("engine", "auto")
    kokoro_voice = data.get("voice", "bf_emma")
    lang = data.get("lang", "en-gb")
    speed = float(data.get("speed", 0.94))
    lead_in_pause = float(data.get("leadInPause", 0.4))
    tail_pause = float(data.get("tailPause", 0.55))
    pronunciations: dict[str, str] = data.get("pronunciations", {})
    gemini_style = data.get(
        "geminiStylePrompt",
        "warm, calm, welcoming, unhurried pace like a friendly club host",
    )

    only_slugs: set[str] | None = None
    for arg in sys.argv[1:]:
        if arg.startswith("--only="):
            raw = arg.split("=", 1)[1]
            only_slugs = {s.strip() for s in raw.split(",") if s.strip()}

    generate_ambient_audio_assets()

    # Select engine: auto tries Gemini TTS first, falls back cleanly to Kokoro-82M
    active_engine = "kokoro"
    gemini_client = None
    gemini_model = None
    gemini_voice = None
    gemini_api_mode = None

    if configured_engine in ("auto", "gemini"):
        api_key = load_env_local_var("GEMINI_API_KEY")
        if not api_key:
            print("WARNING: GEMINI_API_KEY not found in env or .env.local — falling back to local Kokoro-82M (bf_emma).")
        else:
            print("Probing Gemini TTS availability...")
            g_model, g_voice, g_mode_or_reason = probe_gemini_tts(api_key, data)
            if g_model and g_voice and g_mode_or_reason:
                from google import genai

                gemini_client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
                gemini_model = g_model
                gemini_voice = g_voice
                gemini_api_mode = g_mode_or_reason
                active_engine = "gemini"
                print(
                    f"Using Gemini TTS: model='{gemini_model}' voice='{gemini_voice}' api='{gemini_api_mode}'"
                )
            else:
                if configured_engine == "gemini":
                    raise RuntimeError(f"Gemini TTS required but unavailable: {g_mode_or_reason}")
                print(
                    f"WARNING: Gemini TTS unavailable ({g_mode_or_reason}). "
                    f"Falling back cleanly to local Kokoro-82M ('{kokoro_voice}')."
                )

    kokoro = None
    if active_engine == "kokoro":
        from kokoro_onnx import Kokoro

        model_path = MODELS_DIR / "kokoro-v1.0.onnx"
        voices_path = MODELS_DIR / "voices-v1.0.bin"
        if not model_path.exists() or not voices_path.exists():
            raise RuntimeError(
                f"Kokoro model files missing under {MODELS_DIR}. See scripts/video-guide/README.md."
            )
        kokoro = Kokoro(str(model_path), str(voices_path))
        print(f"Loaded Kokoro-82M voice='{kokoro_voice}' lang='{lang}' speed={speed}")

    prev_manifest_by_slug: dict[str, dict] = {}
    if only_slugs and AUDIO_MANIFEST_PATH.exists():
        prev_data = json.loads(AUDIO_MANIFEST_PATH.read_text(encoding="utf-8"))
        for prev_ch in prev_data.get("chapters", []):
            prev_manifest_by_slug[prev_ch["slug"]] = prev_ch

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    manifest: dict = {
        "engine": active_engine,
        "model": gemini_model if active_engine == "gemini" else "kokoro-v1.0",
        "voice": gemini_voice if active_engine == "gemini" else kokoro_voice,
        "lang": lang,
        "speed": speed,
        "ambientBedPath": str((AUDIO_BED_DIR / "ambient-bed.wav").relative_to(ROOT)),
        "chapterChimePath": str((AUDIO_BED_DIR / "chapter-chime.wav").relative_to(ROOT)),
        "chapters": [],
    }
    transcripts: dict = {"full-tour": []}

    for chapter in data["chapters"]:
        slug = chapter["slug"]

        if only_slugs and slug not in only_slugs and slug in prev_manifest_by_slug:
            reused = prev_manifest_by_slug[slug]
            manifest["chapters"].append(reused)
            transcripts[slug] = []
            for s in reused.get("scenes", []):
                transcripts[slug].append({"label": s["label"], "text": s["narration"]})
                transcripts["full-tour"].append(
                    {"label": f"Ch. {chapter['number']} · {s['label']}", "text": s["narration"]}
                )
            print(f"  [reused] {slug} ({len(reused.get('scenes', []))} scenes)")
            continue

        chapter_dir = AUDIO_DIR / slug
        chapter_dir.mkdir(parents=True, exist_ok=True)

        chapter_manifest = {
            "slug": slug,
            "number": chapter["number"],
            "title": chapter["title"],
            "subtitle": chapter["subtitle"],
            "scenes": [],
        }
        transcripts[slug] = []

        for scene in chapter["scenes"]:
            scene_id = scene["id"]
            out_audio = chapter_dir / f"{scene_id}.mp3"
            beats = normalize_beats(scene)
            full_display_text = " ".join(b["text"].strip() for b in beats)

            custom_mp3 = CUSTOM_AUDIO_DIR / slug / f"{scene_id}.mp3"
            custom_wav = CUSTOM_AUDIO_DIR / slug / f"{scene_id}.wav"

            if custom_mp3.exists():
                shutil.copy2(custom_mp3, out_audio)
                dur = ffprobe_duration(out_audio)
                cues = build_proportional_cues(full_display_text, dur)
                print(f"  [custom] {slug}/{scene_id}: {dur:.2f}s")
            elif custom_wav.exists():
                encode_loudnorm_mp3(custom_wav, out_audio)
                dur = ffprobe_duration(out_audio)
                cues = build_proportional_cues(full_display_text, dur)
                print(f"  [custom wav] {slug}/{scene_id}: {dur:.2f}s")
            elif active_engine == "gemini" and gemini_client is not None:
                dur, cues = synthesize_scene_gemini(
                    client=gemini_client,
                    model=gemini_model,
                    voice=gemini_voice,
                    api_mode=gemini_api_mode,
                    style_prompt=gemini_style,
                    beats=beats,
                    lead_in_pause=lead_in_pause,
                    tail_pause=tail_pause,
                    pronunciations=pronunciations,
                    out_mp3=out_audio,
                )
                print(f"  [gemini] {slug}/{scene_id}: {dur:.2f}s ({len(cues)} beats)")
            else:
                dur, cues = synthesize_scene_kokoro(
                    kokoro=kokoro,
                    beats=beats,
                    voice=kokoro_voice,
                    lang=lang,
                    speed=speed,
                    lead_in_pause=lead_in_pause,
                    tail_pause=tail_pause,
                    pronunciations=pronunciations,
                    out_mp3=out_audio,
                )
                print(f"  [kokoro] {slug}/{scene_id}: {dur:.2f}s ({len(cues)} beats)")

            scene_entry = {
                "id": scene_id,
                "label": scene["label"],
                "callout": scene["callout"],
                "viewport": scene["viewport"],
                "narration": full_display_text,
                "audioPath": str(out_audio.relative_to(ROOT)),
                "duration": round(dur, 3),
                "cues": cues,
            }
            if scene.get("conceptPlate"):
                scene_entry["conceptPlate"] = scene["conceptPlate"]
            if scene.get("stepLabels"):
                scene_entry["stepLabels"] = scene["stepLabels"]

            chapter_manifest["scenes"].append(scene_entry)
            transcripts[slug].append({"label": scene["label"], "text": full_display_text})
            transcripts["full-tour"].append(
                {"label": f"Ch. {chapter['number']} · {scene['label']}", "text": full_display_text}
            )

        manifest["chapters"].append(chapter_manifest)

    AUDIO_MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    TRANSCRIPTS_PATH.write_text(json.dumps(transcripts, indent=2) + "\n", encoding="utf-8")
    print(f"\nSaved audio manifest -> {AUDIO_MANIFEST_PATH} (engine={active_engine})")
    print(f"Saved transcripts    -> {TRANSCRIPTS_PATH}")


if __name__ == "__main__":
    asyncio.run(main())
