import durationsJson from './video-guide-durations.json'
import transcriptsJson from './video-guide-transcripts.json'

export const PORTAL_GUIDES_BUCKET = 'portal-guides'

export type VideoGuideSlug =
  | 'full-tour'
  | '01-logging-in-and-profile'
  | '02-dashboard-volunteering-immunity'
  | '03-asc-pathways-and-logging-speeches'
  | '04-private-speech-uploads-and-paper-slips'
  | '05-giving-and-reading-private-feedback'
  | '06-role-guides-and-resources'
  | '07-installing-and-using-the-phone-app'

export interface TranscriptCue {
  label: string
  text: string
  startSec?: number
}

export interface VideoGuide {
  slug: VideoGuideSlug
  number: number
  title: string
  shortTitle: string
  summary: string
  durationLabel: string
  keyTakeaways: string[]
  relatedHref: string
  relatedLabel: string
  videoPath: string
  captionsPath: string
  posterPath: string
  transcript: TranscriptCue[]
}

const durations = durationsJson as Record<VideoGuideSlug, string>
const transcripts = transcriptsJson as Record<VideoGuideSlug, TranscriptCue[]>

function makeGuide(
  slug: VideoGuideSlug,
  meta: Omit<VideoGuide, 'slug' | 'durationLabel' | 'videoPath' | 'captionsPath' | 'posterPath' | 'transcript'>,
): VideoGuide {
  return {
    slug,
    ...meta,
    durationLabel: durations[slug] ?? '—',
    videoPath: `${slug}.mp4`,
    captionsPath: `${slug}.vtt`,
    posterPath: `${slug}.jpg`,
    transcript: transcripts[slug] ?? [],
  }
}

export const VIDEO_GUIDES: readonly VideoGuide[] = [
  makeGuide('full-tour', {
    number: 0,
    title: 'Complete Member Tour',
    shortTitle: 'Full Tour',
    summary:
      'A calm, step-by-step tour of everything inside the Winchburgh Speakers Club member portal — from signing in and uploading speeches to installing the phone app and exchanging feedback offline.',
    keyTakeaways: [
      'Covers every core member workflow across all seven bite-sized chapters in one smooth video.',
      'Designed to be watched at your own pace with closed captions and plain-English explanations.',
      'You can jump straight to any individual chapter from the playlist whenever you need a quick refresher.',
    ],
    relatedHref: '/member/dashboard',
    relatedLabel: 'Go to Dashboard →',
  }),
  makeGuide('01-logging-in-and-profile', {
    number: 1,
    title: '1. Logging In & Setting Up Your Profile',
    shortTitle: 'Login & Profile',
    summary:
      'How to sign in safely, update your name and contact details, upload a friendly profile photo, and keep your account ready for club nights.',
    keyTakeaways: [
      'Sign in with the email address you registered with the club — use “Forgot password?” anytime you need a fresh link.',
      'Keep your name and email up to date on your profile so fellow members can recognise you on the programme.',
      'Adding a profile photo is optional and makes it easier for newer members to put a face to a name.',
    ],
    relatedHref: '/member/profile',
    relatedLabel: 'Open My Profile →',
  }),
  makeGuide('02-dashboard-volunteering-immunity', {
    number: 2,
    title: '2. Dashboard, Volunteering & Role Draw Immunity',
    shortTitle: 'Volunteering & Immunity',
    summary:
      'How to read upcoming club sessions on your dashboard, volunteer for a role or speech slot, drop a role if plans change, mark yourself away, and earn draw immunity.',
    keyTakeaways: [
      'Volunteering early for one or more roles or speeches earns you immunity from the random role draw for upcoming sessions.',
      'If you can’t make a session, tap “Can’t attend” so committee admins know to leave you out of the draw.',
      'Need to change plans? You can drop your assigned role cleanly right from your dashboard.',
    ],
    relatedHref: '/member/dashboard',
    relatedLabel: 'Open Dashboard →',
  }),
  makeGuide('03-asc-pathways-and-logging-speeches', {
    number: 3,
    title: '3. Tracking ASC Pathways & Logging a Speech',
    shortTitle: 'Pathways & Speeches',
    summary:
      'How to check your recommended next speech, follow your Foundation, Achievement, Diploma, and Applied Public Speaking progress, add a speech using just three fields, and print your Record of Achievement.',
    keyTakeaways: [
      'The “Add a Speech” form starts with just three essential fields: title, date, and speech level — extra details stay neatly tucked away.',
      'All four ASC speaking pathways live inside My Progress, with your active pathway expanded first.',
      'Already delivered speeches before joining this site? Tick them off using the plain-English pre-portal option.',
    ],
    relatedHref: '/member/speeches?tab=progress',
    relatedLabel: 'Open My Progress →',
  }),
  makeGuide('04-private-speech-uploads-and-paper-slips', {
    number: 4,
    title: '4. Uploading Speeches, Slides & Paper Slips Safely',
    shortTitle: 'Uploads & Paper Slips',
    summary:
      'How to optionally attach scripts, slides, or video links with clear privacy controls — plus a phone walkthrough showing how to photograph a handwritten paper evaluation slip.',
    keyTakeaways: [
      'Uploads default to “Only me (private)” — you choose explicitly whether to share with your evaluator or club members.',
      'Attach scripts or slides (PDF, Word, PowerPoint, text) or paste a safe HTTPS video link such as unlisted YouTube.',
      'Prefer paper feedback? Snap a photo of your handwritten evaluation slip on your phone and keep it saved privately.',
    ],
    relatedHref: '/member/speeches?tab=speeches',
    relatedLabel: 'Open My Speeches →',
  }),
  makeGuide('05-giving-and-reading-private-feedback', {
    number: 5,
    title: '5. Giving & Reading Private Feedback',
    shortTitle: 'Private Feedback',
    summary:
      'How to read your private evaluator and audience feedback, manage email notifications, and — from your phone at a club night — leave an evaluation or quick encouragement note.',
    keyTakeaways: [
      'All written feedback is strictly speaker-private: only you, the person who wrote it, and club admins can read it.',
      'Check the unread badge on My Speeches to spot new notes, and toggle feedback emails on or off anytime.',
      'Use “Give Feedback” on your phone to leave your assigned evaluation or a short, encouraging slip for fellow speakers.',
    ],
    relatedHref: '/member/speeches?tab=feedback',
    relatedLabel: 'Open Give Feedback →',
  }),
  makeGuide('06-role-guides-and-resources', {
    number: 6,
    title: '6. Role Guides & Club Resources',
    shortTitle: 'Role Guides',
    summary:
      'Where to find calm, practical guides for every club-night role — Chairperson, Timekeeper, Topics Chair, Evaluator, and General Evaluator — whenever you sign up for something new.',
    keyTakeaways: [
      'Open Role Resources to browse step-by-step preparation sheets and downloadable templates for each role.',
      'When you are drawn for a role by email, the message links directly to the matching role guide.',
      'Print a clean one-page sheet before a meeting, or tap “Save for offline” on any PDF to keep it on your phone.',
    ],
    relatedHref: '/member/resources',
    relatedLabel: 'Browse Role Resources →',
  }),
  makeGuide('07-installing-and-using-the-phone-app', {
    number: 7,
    title: '7. Installing & Using the Phone App',
    shortTitle: 'Phone App & Offline',
    summary:
      'How to install the Winchburgh portal on your iPhone or Android home screen (no app store needed), save role PDFs for offline use, and draft feedback even when venue Wi-Fi drops.',
    keyTakeaways: [
      'On iPhone use Share → Add to Home Screen; on Android tap “Install app” on your Dashboard or Profile.',
      'Upcoming meetings, speeches, and text role guides cache automatically — plus tap “Save for offline” on any role PDF.',
      'If Wi-Fi drops at a meeting, notes and evaluations save safely to Pending Sync and send automatically once signal returns.',
    ],
    relatedHref: '/member/profile',
    relatedLabel: 'Open Install Guide →',
  }),
]

const GUIDE_MAP = new Map<string, VideoGuide>(
  VIDEO_GUIDES.map((g) => [g.slug, g]),
)

export function getVideoGuideBySlug(slug: string | null | undefined): VideoGuide | null {
  if (!slug || typeof slug !== 'string') return null
  const clean = slug.trim()
  if (!clean) return null
  return GUIDE_MAP.get(clean) ?? null
}

export function resolveVideoGuideSlug(raw?: string | null): VideoGuide {
  return getVideoGuideBySlug(raw) ?? VIDEO_GUIDES[0]
}
