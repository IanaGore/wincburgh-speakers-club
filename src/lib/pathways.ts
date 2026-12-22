export const VALID_PATHWAY_CODES = [
  'F1', 'F2', 'F3', 'F4', 'F5',
  'A1', 'A2', 'A3', 'A4', 'A5',
  'DM1', 'DM2', 'DM3',
  'DO1', 'DO2', 'DO3', 'DO4',
  'AP1', 'AP2', 'AP3', 'AP4', 'AP5', 'AP6',
] as const

export type PathwayCode = typeof VALID_PATHWAY_CODES[number]

export const GENERAL_PATHWAY_CODE = 'GENERAL'
export const GENERAL_PATHWAY_LABEL = 'General / Non-pathway'

export type PathwayTier = 'foundation' | 'advanced' | 'diploma' | 'applied'
export type DiplomaGroup = 'mandatory' | 'optional'

export const APPLIED_PURPOSES = [
  { value: 'inform', label: 'Inform' },
  { value: 'persuade', label: 'Persuade' },
  { value: 'entertain', label: 'Entertain' },
  { value: 'pay_tribute', label: 'Pay Tribute' },
] as const

export type AppliedPurpose = typeof APPLIED_PURPOSES[number]['value']

export const APPLIED_CONFIRMATION_STATES = [
  { value: 'pending', label: 'Pending audience vote' },
  { value: 'confirmed', label: 'Confirmed by audience' },
  { value: 'not_confirmed', label: 'Not yet confirmed — try again' },
] as const

export type AppliedConfirmationState = typeof APPLIED_CONFIRMATION_STATES[number]['value']

export function isValidAppliedPurpose(value: string | null | undefined): value is AppliedPurpose {
  if (!value) return false
  return APPLIED_PURPOSES.some(p => p.value === value)
}

export function isValidAppliedConfirmation(
  value: string | null | undefined,
): value is AppliedConfirmationState {
  if (!value) return false
  return APPLIED_CONFIRMATION_STATES.some(s => s.value === value)
}

export function getAppliedPurposeLabel(value: string | null | undefined): string | null {
  if (!value) return null
  return APPLIED_PURPOSES.find(p => p.value === value)?.label ?? null
}

export function getAppliedConfirmationLabel(value: string | null | undefined): string {
  return (
    APPLIED_CONFIRMATION_STATES.find(s => s.value === value)?.label ??
    'Pending audience vote'
  )
}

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
  diplomaMandatory: [
    { code: 'DM1', name: 'Impromptu Speech' },
    { code: 'DM2', name: 'Speaking to a non-ASC Audience' },
    { code: 'DM3', name: 'Using Presentation Aids' },
  ],
  diplomaOptional: [
    { code: 'DO1', name: 'Giving a Lecture' },
    { code: 'DO2', name: 'Making a Business Presentation' },
    { code: 'DO3', name: 'Speeches for Occasions' },
    { code: 'DO4', name: 'Prepared Speaking Without Notes' },
  ],
  applied: [
    { code: 'AP1', name: 'Applied Speech 1' },
    { code: 'AP2', name: 'Applied Speech 2' },
    { code: 'AP3', name: 'Applied Speech 3' },
    { code: 'AP4', name: 'Applied Speech 4' },
    { code: 'AP5', name: 'Applied Speech 5' },
    { code: 'AP6', name: 'Applied Speech 6' },
  ],
} as const

export type PathwayDetail = {
  code: PathwayCode
  tier: PathwayTier
  name: string
  aim: string
  criteria: readonly string[]
  requiresPass: boolean
  diplomaGroup?: DiplomaGroup
  requiresAudienceConfirmation?: boolean
}

export const PATHWAY_DETAILS: Record<PathwayCode, PathwayDetail> = {
  // ── Foundation Certificate (F1–F5) ─────────────────────────────────────────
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
    requiresPass: false,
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
    requiresPass: false,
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
    requiresPass: false,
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
    requiresPass: false,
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
    requiresPass: false,
  },

  // ── ASC Certificate of Achievement (A1–A5) ─────────────────────────────────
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
    requiresPass: true,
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
    requiresPass: true,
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
    requiresPass: true,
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
    requiresPass: true,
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
    requiresPass: true,
  },

  // ── Diploma in Public Speaking (3 mandatory + 2 of 4 optional) ─────────────
  DM1: {
    code: 'DM1',
    tier: 'diploma',
    diplomaGroup: 'mandatory',
    name: 'Impromptu Speech',
    aim: 'Organise your thoughts on the spot and deliver a clear, poised impromptu speech with minimal preparation.',
    criteria: [
      'Quickly identifies a clear angle or central point',
      'Logical structure (opening, supporting points, clean finish)',
      'Composure, confident delivery, and good time management',
    ],
    requiresPass: true,
  },
  DM2: {
    code: 'DM2',
    tier: 'diploma',
    diplomaGroup: 'mandatory',
    name: 'Speaking to a non-ASC Audience',
    aim: 'Adapt your speech confidently for an external group outside your speakers club.',
    criteria: [
      'Content, tone, and language tailored to the outside audience',
      'Clear engagement and relevance without club jargon',
      'Strong ambassadorial presence and timing',
    ],
    requiresPass: true,
  },
  DM3: {
    code: 'DM3',
    tier: 'diploma',
    diplomaGroup: 'mandatory',
    name: 'Using Presentation Aids',
    aim: 'Use slides, props, or visual aids smoothly so they enhance — never overshadow — your spoken message.',
    criteria: [
      'Visual aids are simple, readable, and genuinely add value',
      'Speaker maintains eye contact with the audience, not the screen',
      'Smooth setup, transitions, and handling of aids',
    ],
    requiresPass: true,
  },
  DO1: {
    code: 'DO1',
    tier: 'diploma',
    diplomaGroup: 'optional',
    name: 'Giving a Lecture',
    aim: 'Teach a detailed subject in an engaging, well-structured way that leaves listeners genuinely informed.',
    criteria: [
      'Deep subject clarity pitched at the right level for listeners',
      'Clear signposting, examples, and pacing across a longer slot',
      'Effective summary of key takeaways (and Q&A handling if used)',
    ],
    requiresPass: true,
  },
  DO2: {
    code: 'DO2',
    tier: 'diploma',
    diplomaGroup: 'optional',
    name: 'Making a Business Presentation',
    aim: 'Present a persuasive proposal, briefing, or update suited to a workplace or committee audience.',
    criteria: [
      'Clear objective, problem framing, and evidence-backed recommendations',
      'Crisp executive structure and confident commercial tone',
      'Actionable close with clear next steps or decision asked',
    ],
    requiresPass: true,
  },
  DO3: {
    code: 'DO3',
    tier: 'diploma',
    diplomaGroup: 'optional',
    name: 'Speeches for Occasions',
    aim: 'Deliver an appropriate, memorable speech for a special event such as a toast, vote of thanks, or celebration.',
    criteria: [
      'Tone perfectly matched to the occasion and audience',
      'Warm, personal touches without cliches or over-running',
      'Gracious, confident close (such as proposing the toast or thanks)',
    ],
    requiresPass: true,
  },
  DO4: {
    code: 'DO4',
    tier: 'diploma',
    diplomaGroup: 'optional',
    name: 'Prepared Speaking Without Notes',
    aim: 'Deliver a polished, well-structured speech entirely without lectern notes or cue cards.',
    criteria: [
      'Natural, conversational recall rather than robotic memorisation',
      'Seamless flow between points with full freedom of gesture',
      'Unbroken connection and eye contact with the audience',
    ],
    requiresPass: true,
  },

  // ── Certificate in Applied Public Speaking (AP1–AP6) ───────────────────────
  AP1: {
    code: 'AP1',
    tier: 'applied',
    name: 'Applied Speech 1',
    aim: 'State a clear purpose (inform, persuade, entertain, or pay tribute) and measurable objective confirmed by the audience.',
    criteria: [
      'Clear speech purpose chosen in advance',
      'Specific, measurable objective stated for the audience',
      'Audience vote or show of hands confirms the objective was achieved',
    ],
    requiresPass: false,
    requiresAudienceConfirmation: true,
  },
  AP2: {
    code: 'AP2',
    tier: 'applied',
    name: 'Applied Speech 2',
    aim: 'Design and deliver a purposeful speech whose real-world effect on listeners is confirmed by the audience.',
    criteria: [
      'Clear speech purpose chosen in advance',
      'Specific, measurable objective stated for the audience',
      'Audience vote or show of hands confirms the objective was achieved',
    ],
    requiresPass: false,
    requiresAudienceConfirmation: true,
  },
  AP3: {
    code: 'AP3',
    tier: 'applied',
    name: 'Applied Speech 3',
    aim: 'Shape language, evidence, and delivery to achieve a specific outcome confirmed by the room.',
    criteria: [
      'Clear speech purpose chosen in advance',
      'Specific, measurable objective stated for the audience',
      'Audience vote or show of hands confirms the objective was achieved',
    ],
    requiresPass: false,
    requiresAudienceConfirmation: true,
  },
  AP4: {
    code: 'AP4',
    tier: 'applied',
    name: 'Applied Speech 4',
    aim: 'Test your versatility with a chosen purpose and measurable goal confirmed by audience response.',
    criteria: [
      'Clear speech purpose chosen in advance',
      'Specific, measurable objective stated for the audience',
      'Audience vote or show of hands confirms the objective was achieved',
    ],
    requiresPass: false,
    requiresAudienceConfirmation: true,
  },
  AP5: {
    code: 'AP5',
    tier: 'applied',
    name: 'Applied Speech 5',
    aim: 'Deliver an assured, audience-focused speech that hits its intended objective by show of hands.',
    criteria: [
      'Clear speech purpose chosen in advance',
      'Specific, measurable objective stated for the audience',
      'Audience vote or show of hands confirms the objective was achieved',
    ],
    requiresPass: false,
    requiresAudienceConfirmation: true,
  },
  AP6: {
    code: 'AP6',
    tier: 'applied',
    name: 'Applied Speech 6',
    aim: 'Complete your Applied Public Speaking certificate with a final purpose-driven speech confirmed by the audience.',
    criteria: [
      'Clear speech purpose chosen in advance',
      'Specific, measurable objective stated for the audience',
      'Audience vote or show of hands confirms the objective was achieved',
    ],
    requiresPass: false,
    requiresAudienceConfirmation: true,
  },
}

export const ALL_PATHWAY_ITEMS: readonly PathwayDetail[] = VALID_PATHWAY_CODES.map(
  code => PATHWAY_DETAILS[code],
)

export type PathwayOptGroup = {
  label: string
  options: readonly { code: PathwayCode; name: string }[]
}

export function getPathwayOptGroups(): readonly PathwayOptGroup[] {
  return [
    { label: 'Foundation Certificate (F1–F5)', options: PATHWAY_DEFINITIONS.foundation },
    { label: 'Certificate of Achievement (A1–A5)', options: PATHWAY_DEFINITIONS.advanced },
    { label: 'Diploma — Mandatory (choose all 3)', options: PATHWAY_DEFINITIONS.diplomaMandatory },
    { label: 'Diploma — Optional (choose any 2)', options: PATHWAY_DEFINITIONS.diplomaOptional },
    { label: 'Applied Public Speaking (AP1–AP6)', options: PATHWAY_DEFINITIONS.applied },
  ]
}

export const TIER_ORDER: readonly PathwayTier[] = [
  'foundation',
  'advanced',
  'diploma',
  'applied',
]

export const TIER_LABELS: Record<PathwayTier, string> = {
  foundation: 'Foundation Certificate',
  advanced: 'Certificate of Achievement',
  diploma: 'Diploma in Public Speaking',
  applied: 'Certificate in Applied Public Speaking',
}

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
  return code !== null && PATHWAY_DETAILS[code].tier === 'foundation'
}

export function isAdvancedCode(value: string | null | undefined): boolean {
  const code = normalizePathwayCode(value)
  return code !== null && PATHWAY_DETAILS[code].tier === 'advanced'
}

export function isDiplomaCode(value: string | null | undefined): boolean {
  const code = normalizePathwayCode(value)
  return code !== null && PATHWAY_DETAILS[code].tier === 'diploma'
}

export function isDiplomaMandatoryCode(value: string | null | undefined): boolean {
  const code = normalizePathwayCode(value)
  return code !== null && PATHWAY_DETAILS[code].diplomaGroup === 'mandatory'
}

export function isDiplomaOptionalCode(value: string | null | undefined): boolean {
  const code = normalizePathwayCode(value)
  return code !== null && PATHWAY_DETAILS[code].diplomaGroup === 'optional'
}

export function isAppliedCode(value: string | null | undefined): boolean {
  const code = normalizePathwayCode(value)
  return code !== null && PATHWAY_DETAILS[code].tier === 'applied'
}

export function requiresEvaluatorPass(value: string | null | undefined): boolean {
  const code = normalizePathwayCode(value)
  return code !== null && PATHWAY_DETAILS[code].requiresPass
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

export function getPathwayShortLabel(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? ''
  if (!trimmed) return '—'
  if (trimmed.toUpperCase() === GENERAL_PATHWAY_CODE) return 'General'
  const code = normalizePathwayCode(trimmed)
  return code ?? trimmed
}

export type SpeechSummaryInput = {
  id: string
  title: string
  pathway?: string | null
  speech_date?: string | null
  status?: string | null
  evaluation_outcome?: string | null
  applied_purpose?: string | null
  applied_objective?: string | null
  applied_audience_confirmed?: string | null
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

export type PathwaySummaryItem = PathwayDetail & {
  completed: boolean
  completedAt: string | null
  primaryTitle: string | null
  attemptCount: number
  attempts: (SpeechSummaryInput & { effectiveStatus: EffectiveSpeechStatus })[]
  manualEntry: ManualProgressInput | null
  latestOutcome: EffectiveSpeechStatus | null
  primaryPurpose: string | null
  primaryConfirmation: string | null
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
      if (detail.requiresPass) {
        return a.effectiveStatus === 'passed'
      }
      if (detail.requiresAudienceConfirmation) {
        return (
          (a.effectiveStatus === 'delivered' || a.effectiveStatus === 'passed') &&
          a.applied_audience_confirmed === 'confirmed'
        )
      }
      return a.effectiveStatus === 'delivered' || a.effectiveStatus === 'passed'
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
    const primaryPurpose =
      completingSpeeches[0]?.applied_purpose ?? attempts[0]?.applied_purpose ?? null
    const primaryConfirmation =
      completingSpeeches[0]?.applied_audience_confirmed ??
      attempts[0]?.applied_audience_confirmed ??
      (manualCompleted && detail.requiresAudienceConfirmation ? 'confirmed' : null)

    const latestOutcome: EffectiveSpeechStatus | null = attempts[0]
      ? attempts[0].effectiveStatus
      : manualCompleted
        ? detail.requiresPass
          ? 'passed'
          : 'delivered'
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
      primaryPurpose,
      primaryConfirmation,
    }
  })
}

export type TrackProgressSummary = {
  foundation: { done: number; required: number; completed: boolean }
  advanced: { done: number; required: number; completed: boolean }
  diploma: {
    mandatoryDone: number
    mandatoryRequired: number
    optionalDone: number
    optionalRequired: number
    done: number
    required: number
    completed: boolean
  }
  applied: { done: number; required: number; completed: boolean }
  activeTier: PathwayTier
  activeTierLabel: string
  activeDone: number
  activeRequired: number
  nextMilestone: PathwaySummaryItem | null
  allComplete: boolean
}

export function computeTrackProgress(
  summary: readonly PathwaySummaryItem[],
): TrackProgressSummary {
  const foundationItems = summary.filter(i => i.tier === 'foundation')
  const advancedItems = summary.filter(i => i.tier === 'advanced')
  const diplomaMandatory = summary.filter(
    i => i.tier === 'diploma' && i.diplomaGroup === 'mandatory',
  )
  const diplomaOptional = summary.filter(
    i => i.tier === 'diploma' && i.diplomaGroup === 'optional',
  )
  const appliedItems = summary.filter(i => i.tier === 'applied')

  const foundationDone = foundationItems.filter(i => i.completed).length
  const advancedDone = advancedItems.filter(i => i.completed).length
  const mandatoryDone = diplomaMandatory.filter(i => i.completed).length
  const optionalDone = diplomaOptional.filter(i => i.completed).length
  const appliedDone = appliedItems.filter(i => i.completed).length

  const foundation = {
    done: foundationDone,
    required: 5,
    completed: foundationDone >= 5,
  }
  const advanced = {
    done: advancedDone,
    required: 5,
    completed: advancedDone >= 5,
  }
  const diploma = {
    mandatoryDone,
    mandatoryRequired: 3,
    optionalDone,
    optionalRequired: 2,
    done: mandatoryDone + Math.min(optionalDone, 2),
    required: 5,
    completed: mandatoryDone >= 3 && optionalDone >= 2,
  }
  const applied = {
    done: appliedDone,
    required: 6,
    completed: appliedDone >= 6,
  }

  let activeTier: PathwayTier = 'applied'
  let activeDone = applied.done
  let activeRequired = applied.required
  let nextMilestone: PathwaySummaryItem | null = null

  if (!foundation.completed) {
    activeTier = 'foundation'
    activeDone = foundation.done
    activeRequired = foundation.required
    nextMilestone = foundationItems.find(i => !i.completed) ?? null
  } else if (!advanced.completed) {
    activeTier = 'advanced'
    activeDone = advanced.done
    activeRequired = advanced.required
    nextMilestone = advancedItems.find(i => !i.completed) ?? null
  } else if (!diploma.completed) {
    activeTier = 'diploma'
    activeDone = diploma.done
    activeRequired = diploma.required
    nextMilestone =
      diplomaMandatory.find(i => !i.completed) ??
      diplomaOptional.find(i => !i.completed) ??
      null
  } else if (!applied.completed) {
    activeTier = 'applied'
    activeDone = applied.done
    activeRequired = applied.required
    nextMilestone = appliedItems.find(i => !i.completed) ?? null
  }

  const allComplete =
    foundation.completed && advanced.completed && diploma.completed && applied.completed

  return {
    foundation,
    advanced,
    diploma,
    applied,
    activeTier,
    activeTierLabel: TIER_LABELS[activeTier],
    activeDone,
    activeRequired,
    nextMilestone,
    allComplete,
  }
}
