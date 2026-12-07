export const VALID_PATHWAY_CODES = ['F1','F2','F3','F4','F5','A1','A2','A3','A4','A5'] as const
export type PathwayCode = typeof VALID_PATHWAY_CODES[number]

export const GENERAL_PATHWAY_CODE = 'GENERAL'
export const GENERAL_PATHWAY_LABEL = 'General / Non-pathway'

export const PATHWAY_DEFINITIONS = {
  foundation: [
    { code: 'F1', name: 'Public Speaking Cheat Sheet' },
    { code: 'F2', name: 'Speech Construction Guidance' },
    { code: 'F3', name: 'Mean What You Say' },
    { code: 'F4', name: 'Body Talk' },
    { code: 'F5', name: 'Vocal Impact' },
  ],
  advanced: [
    { code: 'A1', name: 'Using Language Creatively' },
    { code: 'A2', name: 'Telling the Story' },
    { code: 'A3', name: 'Beyond the Jokes' },
    { code: 'A4', name: 'Speak and Connect' },
    { code: 'A5', name: 'Showcase Speech' },
  ],
} as const

export type PathwayTier = 'foundation' | 'advanced'

export type PathwayDetail = {
  code: PathwayCode
  tier: PathwayTier
  name: string
  aim: string
  criteria: readonly string[]
}

export const PATHWAY_DETAILS: Record<PathwayCode, PathwayDetail> = {
  F1: {
    code: 'F1',
    tier: 'foundation',
    name: 'Public Speaking Cheat Sheet',
    aim: 'Take the floor with confidence on a familiar topic and deliver a clear core message.',
    criteria: [
      'Clear core message from start to finish',
      'Composure at the lectern and eye contact with the room',
      'Appropriate timing within the allocated slot',
    ],
  },
  F2: {
    code: 'F2',
    tier: 'foundation',
    name: 'Speech Construction Guidance',
    aim: 'Structure a speech with a purposeful opening, logically linked body points, and memorable close.',
    criteria: [
      'Hook in the introduction that sets up the theme',
      'Smooth transitions between main points',
      'Conclusion that reinforces the central message',
    ],
  },
  F3: {
    code: 'F3',
    tier: 'foundation',
    name: 'Mean What You Say',
    aim: 'Speak with genuine conviction and sincerity so the audience feels your commitment to the subject.',
    criteria: [
      'Authentic passion and clear point of view',
      'Persuasive, purposeful language',
      'Credible delivery that matches the message',
    ],
  },
  F4: {
    code: 'F4',
    tier: 'foundation',
    name: 'Body Talk',
    aim: 'Use posture, purposeful movement, facial expression, and natural gestures to reinforce meaning.',
    criteria: [
      'Open stance and deliberate use of the speaking space',
      'Natural, descriptive hand gestures',
      'Facial expression aligned with emotional tone',
    ],
  },
  F5: {
    code: 'F5',
    tier: 'foundation',
    name: 'Vocal Impact',
    aim: 'Vary pace, pitch, volume, and strategic pauses to bring words to life.',
    criteria: [
      'Clear projection and articulation across the room',
      'Deliberate pauses for emphasis and audience processing',
      'Noticeable variation in pace, tone, and volume',
    ],
  },
  A1: {
    code: 'A1',
    tier: 'advanced',
    name: 'Using Language Creatively',
    aim: 'Paint vivid pictures with fresh imagery, metaphor, rhythm, and economical phrasing.',
    criteria: [
      'Descriptive imagery and sensory detail',
      'Deliberate rhetorical devices (triads, contrast, metaphor)',
      'Concise wording free of unnecessary filler',
    ],
  },
  A2: {
    code: 'A2',
    tier: 'advanced',
    name: 'Telling the Story',
    aim: 'Craft a compelling narrative with characters, tension, turning point, and emotional payoff.',
    criteria: [
      'Distinct narrative arc with stakes and resolution',
      'Distinct voices or perspectives bringing characters alive',
      'Strong pacing that builds and releases tension',
    ],
  },
  A3: {
    code: 'A3',
    tier: 'advanced',
    name: 'Beyond the Jokes',
    aim: 'Weave wit, timing, and observational humour naturally into a speech with substance.',
    criteria: [
      'Humour integrated with the core message rather than standalone gags',
      'Comic timing, setup, and beat pauses',
      'Audience-appropriate tone and self-awareness',
    ],
  },
  A4: {
    code: 'A4',
    tier: 'advanced',
    name: 'Speak and Connect',
    aim: 'Build immediate rapport, read the room, and adapt delivery to create a shared experience.',
    criteria: [
      'Warmth, presence, and conversational connection',
      'Responsive awareness of audience reactions',
      'Relatable framing that draws listeners in',
    ],
  },
  A5: {
    code: 'A5',
    tier: 'advanced',
    name: 'Showcase Speech',
    aim: 'Bring structure, conviction, body language, voice, and craft together into a polished feature speech.',
    criteria: [
      'Seamless integration of Foundation and Advanced skills',
      'Memorable opening, strong arc, and resonant close',
      'Confident mastery of stage, voice, and audience connection',
    ],
  },
}

export const ALL_PATHWAY_ITEMS: readonly PathwayDetail[] = [
  ...PATHWAY_DEFINITIONS.foundation.map(item => PATHWAY_DETAILS[item.code]),
  ...PATHWAY_DEFINITIONS.advanced.map(item => PATHWAY_DETAILS[item.code]),
]

export function isValidPathwayCode(value: string | null | undefined): value is PathwayCode {
  if (!value) return false
  return (VALID_PATHWAY_CODES as readonly string[]).includes(value)
}

export function normalizePathwayCode(value: string | null | undefined): PathwayCode | null {
  if (!value) return null
  const normalized = value.trim().toUpperCase()
  return isValidPathwayCode(normalized) ? normalized : null
}

export function isFoundationCode(value: string | null | undefined): boolean {
  const code = normalizePathwayCode(value)
  return code !== null && code.startsWith('F')
}

export function isAdvancedCode(value: string | null | undefined): boolean {
  const code = normalizePathwayCode(value)
  return code !== null && code.startsWith('A')
}

export function getPathwayLabel(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? ''
  if (!trimmed) return '—'
  if (trimmed.toUpperCase() === GENERAL_PATHWAY_CODE) return GENERAL_PATHWAY_LABEL
  const code = normalizePathwayCode(trimmed)
  if (code) {
    return `${code} — ${PATHWAY_DETAILS[code].name}`
  }
  return trimmed
}

export type SpeechSummaryInput = {
  id: string
  title: string
  pathway?: string | null
  speech_date?: string | null
  status?: string | null
  evaluation_outcome?: string | null
}

export type ManualProgressInput = {
  pathway_code: string
  completed: boolean
  completed_at: string | null
  speech_title: string | null
}

export type EffectiveSpeechStatus = 'planned' | 'delivered' | 'passed' | 'retry'

export function resolveEffectiveSpeechStatus(
  speech: Pick<SpeechSummaryInput, 'status' | 'speech_date' | 'evaluation_outcome'>,
  todayIso: string,
): EffectiveSpeechStatus {
  if (speech.status === 'passed' || speech.evaluation_outcome === 'passed') return 'passed'
  if (speech.status === 'retry' || speech.evaluation_outcome === 'retry') return 'retry'
  if (speech.status === 'planned') return 'planned'
  if (speech.status === 'delivered') return 'delivered'
  if (speech.speech_date && speech.speech_date > todayIso) return 'planned'
  return 'delivered'
}

export type PathwaySummaryItem = {
  code: PathwayCode
  tier: PathwayTier
  name: string
  aim: string
  criteria: readonly string[]
  completed: boolean
  completedAt: string | null
  primaryTitle: string | null
  attemptCount: number
  attempts: (SpeechSummaryInput & { effectiveStatus: EffectiveSpeechStatus })[]
  manualEntry: ManualProgressInput | null
  latestOutcome: EffectiveSpeechStatus | null
}

export function computePathwaySummary(
  speeches: readonly SpeechSummaryInput[],
  manualProgress: readonly ManualProgressInput[],
  todayIso: string = new Date().toISOString().slice(0, 10),
): PathwaySummaryItem[] {
  const manualMap = new Map<string, ManualProgressInput>()
  for (const entry of manualProgress) {
    const code = normalizePathwayCode(entry.pathway_code)
    if (code) manualMap.set(code, entry)
  }

  return ALL_PATHWAY_ITEMS.map(detail => {
    const manualEntry = manualMap.get(detail.code) ?? null
    const attempts = speeches
      .filter(s => normalizePathwayCode(s.pathway) === detail.code)
      .map(s => ({
        ...s,
        effectiveStatus: resolveEffectiveSpeechStatus(s, todayIso),
      }))
      .sort((a, b) => (b.speech_date ?? '').localeCompare(a.speech_date ?? ''))

    const completingSpeeches = attempts.filter(a => {
      if (detail.tier === 'foundation') {
        return a.effectiveStatus === 'delivered' || a.effectiveStatus === 'passed'
      }
      return a.effectiveStatus === 'passed'
    })

    const manualCompleted = Boolean(manualEntry?.completed)
    const completed = manualCompleted || completingSpeeches.length > 0
    const completedAt =
      completingSpeeches[0]?.speech_date ?? manualEntry?.completed_at ?? null
    const primaryTitle =
      completingSpeeches[0]?.title ??
      manualEntry?.speech_title ??
      attempts[0]?.title ??
      null

    const latestOutcome: EffectiveSpeechStatus | null = attempts[0]
      ? attempts[0].effectiveStatus
      : manualCompleted
        ? 'delivered'
        : null

    return {
      ...detail,
      completed,
      completedAt,
      primaryTitle,
      attemptCount: attempts.length,
      attempts,
      manualEntry,
      latestOutcome,
    }
  })
}
