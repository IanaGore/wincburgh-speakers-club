import { describe, expect, it } from 'vitest'
import {
  VIDEO_GUIDES,
  getVideoGuideBySlug,
  resolveVideoGuideSlug,
} from '../video-guides'

describe('video-guides catalogue', () => {
  it('defines all 8 canonical guide entries with safe storage paths', () => {
    expect(VIDEO_GUIDES).toHaveLength(8)
    expect(VIDEO_GUIDES.map((g) => g.slug)).toEqual([
      'full-tour',
      '01-logging-in-and-profile',
      '02-dashboard-volunteering-immunity',
      '03-asc-pathways-and-logging-speeches',
      '04-private-speech-uploads-and-paper-slips',
      '05-giving-and-reading-private-feedback',
      '06-role-guides-and-resources',
      '07-installing-and-using-the-phone-app',
    ])

    for (const guide of VIDEO_GUIDES) {
      expect(guide.videoPath).toBe(`${guide.slug}.mp4`)
      expect(guide.captionsPath).toBe(`${guide.slug}.vtt`)
      expect(guide.posterPath).toBe(`${guide.slug}.jpg`)
      expect(guide.keyTakeaways.length).toBe(3)
      expect(guide.relatedHref.startsWith('/member/')).toBe(true)
    }
  })

  it('rejects unknown and path-traversal slugs strictly', () => {
    expect(getVideoGuideBySlug('')).toBeNull()
    expect(getVideoGuideBySlug(null)).toBeNull()
    expect(getVideoGuideBySlug('../secret')).toBeNull()
    expect(getVideoGuideBySlug('01-logging-in-and-profile.mp4')).toBeNull()
    expect(getVideoGuideBySlug('full-tour/extra')).toBeNull()

    expect(getVideoGuideBySlug('04-private-speech-uploads-and-paper-slips')?.number).toBe(4)
  })

  it('falls back to full-tour when resolveVideoGuideSlug receives an invalid slug', () => {
    expect(resolveVideoGuideSlug(undefined).slug).toBe('full-tour')
    expect(resolveVideoGuideSlug('../etc/passwd').slug).toBe('full-tour')
    expect(resolveVideoGuideSlug('02-dashboard-volunteering-immunity').slug).toBe(
      '02-dashboard-volunteering-immunity',
    )
  })

  it('keeps transcript cue startSec timestamps valid and non-decreasing when present', () => {
    for (const guide of VIDEO_GUIDES) {
      let prev = -1
      for (const cue of guide.transcript) {
        if (cue.startSec !== undefined) {
          expect(Number.isFinite(cue.startSec)).toBe(true)
          expect(cue.startSec).toBeGreaterThanOrEqual(0)
          expect(cue.startSec).toBeGreaterThanOrEqual(prev)
          prev = cue.startSec
        }
      }
    }
  })
})
