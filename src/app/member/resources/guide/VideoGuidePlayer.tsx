'use client'

import { useRef } from 'react'
import Link from 'next/link'
import type { VideoGuide, VideoGuideSlug } from '@/lib/video-guides'
import { sendUsageEvents } from '@/lib/usage/client'

export interface VideoGuidePlayerProps {
  activeGuide: VideoGuide
  guides: readonly VideoGuide[]
  videoUrl: string | null
  posterUrl: string | null
  posterUrls?: Partial<Record<VideoGuideSlug, string | null>>
}

function formatCueTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${m}:${String(rem).padStart(2, '0')}`
}

export default function VideoGuidePlayer({
  activeGuide,
  guides,
  videoUrl,
  posterUrl,
  posterUrls,
}: VideoGuidePlayerProps) {
  const playedSlugsRef = useRef<Set<string>>(new Set())
  const videoRef = useRef<HTMLVideoElement | null>(null)

  function handleVideoPlay() {
    if (playedSlugsRef.current.has(activeGuide.slug)) return
    playedSlugsRef.current.add(activeGuide.slug)
    void sendUsageEvents([{ scope: 'portal', event_type: 'video_guide_play' }])
  }

  function handleJumpTo(startSec: number) {
    const el = videoRef.current
    if (!el) return
    el.currentTime = Math.max(0, startSec)
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    void el.play().catch(() => {})
  }

  const nextGuide =
    activeGuide.number >= 1
      ? guides.find((g) => g.number === activeGuide.number + 1) ?? null
      : null

  return (
    <div className="vg-layout">
      <section className="vg-stage" aria-label={activeGuide.title}>
        <div className="vg-player-frame">
          {videoUrl ? (
            <video
              ref={videoRef}
              key={activeGuide.slug}
              className="vg-video"
              controls
              playsInline
              preload="metadata"
              poster={posterUrl ?? undefined}
              onPlay={handleVideoPlay}
            >
              <source src={videoUrl} type="video/mp4" />
              <track
                kind="captions"
                src={`/api/guides/${encodeURIComponent(activeGuide.slug)}/captions`}
                srcLang="en"
                label="English captions"
                default
              />
              Your browser does not support video playback.
            </video>
          ) : (
            <div className="vg-missing">
              <h2>Video coming soon</h2>
              <p>
                This guide chapter is being prepared. You can still read the key takeaways and
                follow the link below.
              </p>
            </div>
          )}
        </div>

        <article className="vg-info">
          <div className="vg-info__top">
            <div className="vg-info__meta">
              <span className="vg-duration">{activeGuide.durationLabel}</span>
              <span className="vg-caption-note">CC · English captions</span>
            </div>
            <h2 className="vg-info__title">{activeGuide.title}</h2>
            <p className="vg-info__summary">{activeGuide.summary}</p>
          </div>

          <div className="vg-takeaways">
            <h3>Key takeaways</h3>
            <ul>
              {activeGuide.keyTakeaways.map((point, idx) => (
                <li key={idx}>{point}</li>
              ))}
            </ul>
          </div>

          <div className="vg-actions">
            <Link href={activeGuide.relatedHref} className="vg-cta">
              {activeGuide.relatedLabel}
            </Link>
            {nextGuide && (
              <Link
                href={`/member/resources/guide?chapter=${encodeURIComponent(nextGuide.slug)}`}
                className="vg-cta vg-cta--secondary"
              >
                Next chapter: {nextGuide.shortTitle} →
              </Link>
            )}
          </div>

          {activeGuide.transcript.length > 0 && (
            <details className="vg-transcript">
              <summary className="vg-transcript__summary">
                Read full transcript &amp; jump to scene
              </summary>
              <div className="vg-transcript__body">
                {activeGuide.transcript.map((cue, idx) => {
                  const canJump = typeof cue.startSec === 'number' && Number.isFinite(cue.startSec) && Boolean(videoUrl)
                  return (
                    <div key={idx} className="vg-cue">
                      {canJump ? (
                        <button
                          type="button"
                          className="vg-cue__jump"
                          onClick={() => handleJumpTo(cue.startSec!)}
                        >
                          <span className="vg-cue__time">{formatCueTime(cue.startSec!)}</span>
                          <span>{cue.label}</span>
                        </button>
                      ) : (
                        <span className="vg-cue__label">{cue.label}</span>
                      )}
                      <p className="vg-cue__text">{cue.text}</p>
                    </div>
                  )
                })}
              </div>
            </details>
          )}
        </article>
      </section>

      <aside className="vg-playlist" aria-label="Video guide chapters">
        <h2 className="vg-playlist__heading">All chapters ({guides.length})</h2>
        <ul className="vg-playlist__list">
          {guides.map((guide) => {
            const isActive = guide.slug === activeGuide.slug
            const href = `/member/resources/guide?chapter=${encodeURIComponent(guide.slug)}`
            const thumbUrl = posterUrls?.[guide.slug] ?? null
            return (
              <li key={guide.slug}>
                <Link
                  href={href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`vg-playlist__item${isActive ? ' is-active' : ''}`}
                >
                  <span className="vg-playlist__item-main">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt=""
                        width={72}
                        height={40}
                        className="vg-playlist__thumb"
                        loading="lazy"
                      />
                    ) : (
                      <span className="vg-playlist__num" aria-hidden="true">
                        {guide.number === 0 ? '★' : guide.number}
                      </span>
                    )}
                    <span className="vg-playlist__title">{guide.shortTitle}</span>
                  </span>
                  <span className="vg-playlist__dur">{guide.durationLabel}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      </aside>
    </div>
  )
}
