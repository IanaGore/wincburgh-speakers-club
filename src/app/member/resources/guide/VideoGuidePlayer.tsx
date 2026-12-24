'use client'

import { useRef } from 'react'
import Link from 'next/link'
import type { VideoGuide } from '@/lib/video-guides'
import { sendUsageEvents } from '@/lib/usage/client'

export interface VideoGuidePlayerProps {
  activeGuide: VideoGuide
  guides: readonly VideoGuide[]
  videoUrl: string | null
  posterUrl: string | null
}

export default function VideoGuidePlayer({
  activeGuide,
  guides,
  videoUrl,
  posterUrl,
}: VideoGuidePlayerProps) {
  const playedSlugsRef = useRef<Set<string>>(new Set())

  function handleVideoPlay() {
    if (playedSlugsRef.current.has(activeGuide.slug)) return
    playedSlugsRef.current.add(activeGuide.slug)
    void sendUsageEvents([{ scope: 'portal', event_type: 'video_guide_play' }])
  }

  return (
    <div className="vg-layout">
      <section className="vg-stage" aria-label={activeGuide.title}>
        <div className="vg-player-frame">
          {videoUrl ? (
            <video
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
          </div>

          {activeGuide.transcript.length > 0 && (
            <details className="vg-transcript">
              <summary className="vg-transcript__summary">Read full transcript</summary>
              <div className="vg-transcript__body">
                {activeGuide.transcript.map((cue, idx) => (
                  <div key={idx} className="vg-cue">
                    <span className="vg-cue__label">{cue.label}</span>
                    <p className="vg-cue__text">{cue.text}</p>
                  </div>
                ))}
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
            return (
              <li key={guide.slug}>
                <Link
                  href={href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`vg-playlist__item${isActive ? ' is-active' : ''}`}
                >
                  <span className="vg-playlist__item-main">
                    <span className="vg-playlist__num" aria-hidden="true">
                      {guide.number === 0 ? '★' : guide.number}
                    </span>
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
