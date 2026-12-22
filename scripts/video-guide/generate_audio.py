#!/usr/bin/env python3
"""
Generate British neural voiceover clips (en-GB-SoniaNeural via edge-tts)
plus exact per-scene durations, WebVTT caption cues, and the transcript JSON
imported by src/lib/video-guides.ts.
"""

import asyncio
import json
import shutil
import subprocess
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_PATH = Path(__file__).resolve().parent / "scripts.json"
CUSTOM_AUDIO_DIR = Path(__file__).resolve().parent / "custom-audio"
WORK_DIR = ROOT / "exports" / "video-guide" / "work"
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


def split_sentences(text: str) -> list[str]:
    """Fallback sentence splitter for proportional captions when boundaries are absent."""
    parts: list[str] = []
    buf = ""
    for ch in text:
        buf += ch
        if ch in ".!?" and len(buf.strip()) > 0:
            parts.append(buf.strip())
            buf = ""
    if buf.strip():
        parts.append(buf.strip())
    return parts or [text.strip()]


def build_proportional_cues(text: str, duration: float) -> list[dict]:
    sentences = split_sentences(text)
    weights = [max(len(s), 1) for s in sentences]
    total = sum(weights)
    cues: list[dict] = []
    cursor = 0.0
    for s, w in zip(sentences, weights):
        seg = duration * (w / total)
        cues.append({"start": round(cursor, 3), "end": round(cursor + seg, 3), "text": s})
        cursor += seg
    return cues


def chunk_words_to_cues(word_events: list[dict], max_chars: int = 78) -> list[dict]:
    cues: list[dict] = []
    current_words: list[str] = []
    current_start: float | None = None
    current_end = 0.0

    for ev in word_events:
        w = ev["text"].strip()
        if not w:
            continue
        start = ev["start"]
        end = ev["end"]
        projected = " ".join(current_words + [w])
        if current_words and (len(projected) > max_chars or (current_words[-1].endswith((".", "!", "?")) and len(" ".join(current_words)) > 24)):
            cues.append(
                {
                    "start": round(current_start if current_start is not None else start, 3),
                    "end": round(current_end, 3),
                    "text": " ".join(current_words),
                }
            )
            current_words = [w]
            current_start = start
            current_end = end
        else:
            if current_start is None:
                current_start = start
            current_words.append(w)
            current_end = end

    if current_words:
        cues.append(
            {
                "start": round(current_start if current_start is not None else 0.0, 3),
                "end": round(current_end, 3),
                "text": " ".join(current_words),
            }
        )
    return cues


async def synthesize_scene(text: str, voice: str, rate: str, out_path: Path) -> list[dict]:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    communicate = edge_tts.Communicate(text, voice=voice, rate=rate, boundary="SentenceBoundary")
    sentence_events: list[dict] = []
    word_events: list[dict] = []

    with out_path.open("wb") as f:
        async for chunk in communicate.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                f.write(chunk["data"])
            elif ctype == "SentenceBoundary":
                start_s = chunk["offset"] / 10_000_000.0
                dur_s = chunk["duration"] / 10_000_000.0
                sentence_events.append(
                    {
                        "start": round(start_s, 3),
                        "end": round(start_s + dur_s, 3),
                        "text": chunk["text"].strip(),
                    }
                )
            elif ctype == "WordBoundary":
                start_s = chunk["offset"] / 10_000_000.0
                dur_s = chunk["duration"] / 10_000_000.0
                word_events.append(
                    {
                        "start": round(start_s, 3),
                        "end": round(start_s + dur_s, 3),
                        "text": chunk["text"].strip(),
                    }
                )

    if sentence_events:
        # Keep caption lines comfortable on screen by wrapping very long sentences
        refined: list[dict] = []
        for ev in sentence_events:
            txt = ev["text"]
            if len(txt) <= 95:
                refined.append(ev)
            else:
                words = txt.split()
                mid = len(words) // 2
                part1 = " ".join(words[:mid])
                part2 = " ".join(words[mid:])
                dur = max(0.5, ev["end"] - ev["start"])
                split_t = ev["start"] + dur * (len(part1) / max(len(txt), 1))
                refined.append({"start": round(ev["start"], 3), "end": round(split_t, 3), "text": part1})
                refined.append({"start": round(split_t, 3), "end": round(ev["end"], 3), "text": part2})
        return refined
    if word_events:
        return chunk_words_to_cues(word_events)
    return []


async def main() -> None:
    if not shutil.which("ffprobe"):
        raise RuntimeError("ffprobe is required. Install ffmpeg first (brew install ffmpeg).")

    data = json.loads(SCRIPTS_PATH.read_text(encoding="utf-8"))
    voice = data.get("voice", "en-GB-SoniaNeural")
    rate = data.get("rate", "-5%")

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    manifest: dict = {"voice": voice, "rate": rate, "chapters": []}
    transcripts: dict = {"full-tour": []}

    for chapter in data["chapters"]:
        slug = chapter["slug"]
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

            custom_mp3 = CUSTOM_AUDIO_DIR / slug / f"{scene_id}.mp3"
            custom_wav = CUSTOM_AUDIO_DIR / slug / f"{scene_id}.wav"

            cues: list[dict]
            if custom_mp3.exists():
                shutil.copy2(custom_mp3, out_audio)
                dur = ffprobe_duration(out_audio)
                cues = build_proportional_cues(scene["narration"], dur)
                print(f"  [custom] {slug}/{scene_id}: {dur:.2f}s")
            elif custom_wav.exists():
                subprocess.check_call(
                    ["ffmpeg", "-y", "-i", str(custom_wav), "-codec:a", "libmp3lame", "-qscale:a", "2", str(out_audio)],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                dur = ffprobe_duration(out_audio)
                cues = build_proportional_cues(scene["narration"], dur)
                print(f"  [custom wav] {slug}/{scene_id}: {dur:.2f}s")
            else:
                cues = await synthesize_scene(scene["narration"], voice, rate, out_audio)
                dur = ffprobe_duration(out_audio)
                if not cues:
                    cues = build_proportional_cues(scene["narration"], dur)
                print(f"  [tts] {slug}/{scene_id}: {dur:.2f}s ({len(cues)} cues)")

            chapter_manifest["scenes"].append(
                {
                    "id": scene_id,
                    "label": scene["label"],
                    "callout": scene["callout"],
                    "viewport": scene["viewport"],
                    "narration": scene["narration"],
                    "audioPath": str(out_audio.relative_to(ROOT)),
                    "duration": round(dur, 3),
                    "cues": cues,
                }
            )
            transcripts[slug].append({"label": scene["label"], "text": scene["narration"]})
            transcripts["full-tour"].append(
                {"label": f"Ch. {chapter['number']} · {scene['label']}", "text": scene["narration"]}
            )

        manifest["chapters"].append(chapter_manifest)

    AUDIO_MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    TRANSCRIPTS_PATH.write_text(json.dumps(transcripts, indent=2) + "\n", encoding="utf-8")
    print(f"\nSaved audio manifest -> {AUDIO_MANIFEST_PATH}")
    print(f"Saved transcripts    -> {TRANSCRIPTS_PATH}")


if __name__ == "__main__":
    asyncio.run(main())
