#!/usr/bin/env python3
"""
Generate warm, natural British voiceover clips using local Kokoro-82M
(`kokoro-onnx` on Python 3.12, voice `bf_emma`) synthesized phrase-by-phrase
with breathing pauses, gentle fades, `-16 LUFS` loudness normalization,
pronunciation overrides (so "Winchburgh" is spoken as in "borough" while
captions keep the correct spelling), exact WebVTT cue timings, and the
transcript JSON imported by src/lib/video-guides.ts.

Also supports `engine: "edge"` fallback and custom human recordings under
`scripts/video-guide/custom-audio/<slug>/<scene-id>.(mp3|wav)`.
"""

import asyncio
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_PATH = Path(__file__).resolve().parent / "scripts.json"
CUSTOM_AUDIO_DIR = Path(__file__).resolve().parent / "custom-audio"
EXPORTS_DIR = ROOT / "exports" / "video-guide"
MODELS_DIR = EXPORTS_DIR / "models"
WORK_DIR = EXPORTS_DIR / "work"
AUDIO_DIR = WORK_DIR / "audio"
AUDIO_MANIFEST_PATH = WORK_DIR / "audio-manifest.json"
TRANSCRIPTS_PATH = ROOT / "src" / "lib" / "video-guide-transcripts.json"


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
        # Match whole term cleanly (handles punctuation like "E.E.C." too)
        pattern = re.escape(term)
        if term[0].isalnum() and term[-1].isalnum():
            pattern = rf"\b{pattern}\b"
        spoken = re.sub(pattern, replacement, spoken)
    return spoken


def trim_and_fade(
    samples: np.ndarray,
    sr: int,
    thresh: float = 0.008,
    pad_s: float = 0.06,
    fade_s: float = 0.015,
) -> np.ndarray:
    arr = np.asarray(samples, dtype=np.float32)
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
    return [{"text": p, "pauseAfter": 0.6} for p in parts]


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
            "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            str(mp3_path),
        ]
    )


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
    sr = 24000
    chunks: list[np.ndarray] = [np.zeros(int(sr * lead_in_pause), dtype=np.float32)]
    cursor = lead_in_pause
    cues: list[dict] = []

    for i, beat in enumerate(beats):
        display_text = beat["text"].strip()
        spoken_text = apply_pronunciations(display_text, pronunciations)
        pause_after = float(beat.get("pauseAfter", 0.6))
        if i == len(beats) - 1:
            pause_after = max(tail_pause, pause_after * 0.6)

        raw_samples, sr = kokoro.create(spoken_text, voice=voice, speed=speed, lang=lang)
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

    actual_dur = ffprobe_duration(out_mp3)
    return actual_dur, cues


async def synthesize_scene_edge(
    beats: list[dict],
    voice: str,
    rate: str,
    lead_in_pause: float,
    tail_pause: float,
    pronunciations: dict[str, str],
    out_mp3: Path,
) -> tuple[float, list[dict]]:
    import edge_tts

    tmp_dir = out_mp3.parent / f".tmp-{out_mp3.stem}"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    concat_lines: list[str] = []
    cues: list[dict] = []

    def make_silence(dur: float, name: str) -> Path:
        p = tmp_dir / name
        subprocess.check_call(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "anullsrc=r=24000:cl=mono",
                "-t",
                f"{dur:.3f}",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "64k",
                str(p),
            ]
        )
        return p

    lead_sil = make_silence(lead_in_pause, "lead.mp3")
    concat_lines.append(f"file '{lead_sil}'")
    cursor = lead_in_pause

    for i, beat in enumerate(beats):
        display_text = beat["text"].strip()
        spoken_text = apply_pronunciations(display_text, pronunciations)
        pause_after = float(beat.get("pauseAfter", 0.6))
        if i == len(beats) - 1:
            pause_after = tail_pause

        beat_mp3 = tmp_dir / f"beat-{i}.mp3"
        await edge_tts.Communicate(spoken_text, voice=voice, rate=rate).save(str(beat_mp3))
        beat_dur = ffprobe_duration(beat_mp3)

        cues.append(
            {
                "start": round(cursor, 3),
                "end": round(cursor + beat_dur, 3),
                "text": display_text,
            }
        )
        concat_lines.append(f"file '{beat_mp3}'")
        sil = make_silence(pause_after, f"sil-{i}.mp3")
        concat_lines.append(f"file '{sil}'")
        cursor += beat_dur + pause_after

    list_path = tmp_dir / "concat.txt"
    list_path.write_text("\n".join(concat_lines), encoding="utf-8")
    subprocess.check_call(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_path),
            "-af",
            "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            str(out_mp3),
        ]
    )
    shutil.rmtree(tmp_dir, ignore_errors=True)
    return ffprobe_duration(out_mp3), cues


async def main() -> None:
    if not shutil.which("ffprobe") or not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg and ffprobe are required (brew install ffmpeg).")

    data = json.loads(SCRIPTS_PATH.read_text(encoding="utf-8"))
    engine = data.get("engine", "kokoro")
    voice = data.get("voice", "bf_emma")
    lang = data.get("lang", "en-gb")
    speed = float(data.get("speed", 0.94))
    rate = data.get("rate", "+0%")
    lead_in_pause = float(data.get("leadInPause", 0.45))
    tail_pause = float(data.get("tailPause", 0.55))
    pronunciations: dict[str, str] = data.get("pronunciations", {})

    only_slugs: set[str] | None = None
    for arg in sys.argv[1:]:
        if arg.startswith("--only="):
            raw = arg.split("=", 1)[1]
            only_slugs = {s.strip() for s in raw.split(",") if s.strip()}

    prev_manifest_by_slug: dict[str, dict] = {}
    if only_slugs and AUDIO_MANIFEST_PATH.exists():
        prev_data = json.loads(AUDIO_MANIFEST_PATH.read_text(encoding="utf-8"))
        for prev_ch in prev_data.get("chapters", []):
            prev_manifest_by_slug[prev_ch["slug"]] = prev_ch

    kokoro = None
    if engine == "kokoro":
        from kokoro_onnx import Kokoro

        model_path = MODELS_DIR / "kokoro-v1.0.onnx"
        voices_path = MODELS_DIR / "voices-v1.0.bin"
        if not model_path.exists() or not voices_path.exists():
            raise RuntimeError(
                f"Kokoro model files missing under {MODELS_DIR}. See scripts/video-guide/README.md."
            )
        kokoro = Kokoro(str(model_path), str(voices_path))
        print(f"Loaded Kokoro-82M voice='{voice}' lang='{lang}' speed={speed}")

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    manifest: dict = {
        "engine": engine,
        "voice": voice,
        "lang": lang,
        "speed": speed,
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
            elif engine == "kokoro" and kokoro is not None:
                dur, cues = synthesize_scene_kokoro(
                    kokoro=kokoro,
                    beats=beats,
                    voice=voice,
                    lang=lang,
                    speed=speed,
                    lead_in_pause=lead_in_pause,
                    tail_pause=tail_pause,
                    pronunciations=pronunciations,
                    out_mp3=out_audio,
                )
                print(f"  [kokoro] {slug}/{scene_id}: {dur:.2f}s ({len(cues)} beats)")
            else:
                dur, cues = await synthesize_scene_edge(
                    beats=beats,
                    voice=voice,
                    rate=rate,
                    lead_in_pause=lead_in_pause,
                    tail_pause=tail_pause,
                    pronunciations=pronunciations,
                    out_mp3=out_audio,
                )
                print(f"  [edge] {slug}/{scene_id}: {dur:.2f}s ({len(cues)} beats)")

            chapter_manifest["scenes"].append(
                {
                    "id": scene_id,
                    "label": scene["label"],
                    "callout": scene["callout"],
                    "viewport": scene["viewport"],
                    "narration": full_display_text,
                    "audioPath": str(out_audio.relative_to(ROOT)),
                    "duration": round(dur, 3),
                    "cues": cues,
                }
            )
            transcripts[slug].append({"label": scene["label"], "text": full_display_text})
            transcripts["full-tour"].append(
                {"label": f"Ch. {chapter['number']} · {scene['label']}", "text": full_display_text}
            )

        manifest["chapters"].append(chapter_manifest)

    AUDIO_MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    TRANSCRIPTS_PATH.write_text(json.dumps(transcripts, indent=2) + "\n", encoding="utf-8")
    print(f"\nSaved audio manifest -> {AUDIO_MANIFEST_PATH}")
    print(f"Saved transcripts    -> {TRANSCRIPTS_PATH}")


if __name__ == "__main__":
    asyncio.run(main())
