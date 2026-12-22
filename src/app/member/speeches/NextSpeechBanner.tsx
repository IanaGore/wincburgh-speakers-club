'use client'

import Link from 'next/link'
import type { TrackProgressSummary } from '@/lib/pathways'

type NextSpeechBannerProps = {
  trackProgress: TrackProgressSummary
  unreadFeedbackCount: number
  onAddSpeech: () => void
}

export default function NextSpeechBanner({
  trackProgress,
  unreadFeedbackCount,
  onAddSpeech,
}: NextSpeechBannerProps) {
  const { nextMilestone, activeTierLabel, activeDone, activeRequired, allComplete } =
    trackProgress
  const pct =
    activeRequired > 0 ? Math.min(100, Math.round((activeDone / activeRequired) * 100)) : 100

  return (
    <section className="next-speech-banner no-print" aria-label="Your next speech">
      <div className="next-speech-banner__content">
        <div className="next-speech-banner__eyebrow">
          <span>{activeTierLabel}</span>
          <span className="next-speech-banner__count">
            {activeDone} of {activeRequired} completed
          </span>
        </div>

        <div
          className="next-speech-banner__bar"
          role="progressbar"
          aria-valuenow={activeDone}
          aria-valuemin={0}
          aria-valuemax={activeRequired}
          aria-label={`${activeTierLabel}: ${activeDone} of ${activeRequired} completed`}
        >
          <div className="next-speech-banner__bar-fill" style={{ width: `${pct}%` }} />
        </div>

        {allComplete ? (
          <>
            <h2 className="next-speech-banner__title">
              Congratulations — you have completed all four ASC speaking tracks!
            </h2>
            <p className="next-speech-banner__aim">
              Keep practising with General speeches, club contests, or revisiting any assignment.
            </p>
          </>
        ) : nextMilestone ? (
          <>
            <h2 className="next-speech-banner__title">
              Your next speech: {nextMilestone.code} — {nextMilestone.name}
            </h2>
            <p className="next-speech-banner__aim">{nextMilestone.aim}</p>
          </>
        ) : null}
      </div>

      <div className="next-speech-banner__actions">
        <button
          type="button"
          onClick={onAddSpeech}
          className="wsc-btn wsc-btn-primary next-speech-banner__cta"
        >
          + Add a Speech
        </button>

        {unreadFeedbackCount > 0 && (
          <Link
            href="/member/speeches?tab=speeches"
            className="wsc-btn next-speech-banner__unread"
          >
            New Feedback ({unreadFeedbackCount})
          </Link>
        )}
      </div>
    </section>
  )
}
