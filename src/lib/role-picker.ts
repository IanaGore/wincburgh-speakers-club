import { getRoleNumber, isSpeechRoleName } from '@/lib/speech-sync'

export type AssignmentSource = 'volunteer' | 'admin' | 'random'

export interface RolePickerConfig {
  volunteerImmunitySessions: number
  randomCooldownSessions: number
  newcomerMinSpeeches: number
}

export const DEFAULT_ROLE_PICKER_CONFIG: RolePickerConfig = {
  volunteerImmunitySessions: 2,
  randomCooldownSessions: 1,
  newcomerMinSpeeches: 2,
}

export interface PickerMember {
  id: string
  full_name: string | null
  is_active?: boolean | null
  club_roles?: string[] | null
  delivered_speeches_count?: number
}

export interface HistoricalAssignment {
  member_id: string | null
  role_name: string
  assignment_source?: AssignmentSource | null
}

export interface HistoricalMeeting {
  id: string
  meeting_date: string
  assignments: HistoricalAssignment[]
}

export interface TargetAssignment {
  id: string
  role_name: string
  member_id: string | null
}

export type ImmunityStatus = 'volunteer_immune' | 'cooldown' | 'eligible'

export interface MemberImmunityInfo {
  memberId: string
  status: ImmunityStatus
  remainingSessions: number
  sessionsSinceLastRole: number
  lastRoleName: string | null
  lastRoleCategory: string | null
  lastSource: AssignmentSource | null
  lastMeetingDate: string | null
  deliveredSpeechesCount: number
  isNewcomer: boolean
  reason: string
}

export type FallbackReason =
  | null
  | 'repeat_role_relaxed'
  | 'immunity_relaxed'
  | 'newcomer_relaxed'

export type DrawSlotTag =
  | 'fair_draw'
  | 'newcomer_friendly'
  | 'immunity_relaxed'
  | 'newcomer_relaxed'
  | 'unfilled'

export interface DrawSlotResult {
  assignmentId: string
  roleName: string
  memberId: string | null
  memberName: string | null
  tag: DrawSlotTag
  fallbackReason: FallbackReason
  isHighPressure: boolean
  warning?: string
}

export interface DrawResult {
  slots: DrawSlotResult[]
  immunityByMember: Record<string, MemberImmunityInfo>
  eligiblePoolIds: string[]
  immuneIds: string[]
  awayIds: string[]
  assignedIds: string[]
  warnings: string[]
}

export function normalizeRoleCategory(roleName: string): string {
  const lower = roleName.trim().toLowerCase()
  if (lower.includes('general evaluator')) return 'general-evaluator'
  if (/^evaluator(\s+\d+)?$/.test(lower)) return 'evaluator'
  if (lower.includes('table topics') || lower.includes('topics')) return 'topics-chair'
  if (lower.includes('timekeeper') || lower === 'timer') return 'timekeeper'
  if (lower.includes('chairperson') || lower === 'chair') return 'chairperson'
  return lower
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function getRoleResourceSlug(roleName: string): string | null {
  if (isSpeechRoleName(roleName)) return 'speaker'
  const category = normalizeRoleCategory(roleName)
  switch (category) {
    case 'chairperson':
    case 'timekeeper':
    case 'evaluator':
    case 'general-evaluator':
    case 'topics-chair':
      return category
    default:
      return null
  }
}

export function isHighPressureRole(roleName: string): boolean {
  const category = normalizeRoleCategory(roleName)
  return (
    category === 'chairperson' ||
    category === 'evaluator' ||
    category === 'general-evaluator'
  )
}

export function isEligibleClubMember(member: PickerMember): boolean {
  if (member.is_active === false) return false
  if (!Array.isArray(member.club_roles)) return false
  return member.club_roles.some((r) => {
    const clean = r.trim().toLowerCase()
    return clean !== '' && clean !== 'guest'
  })
}

export function extractEvaluatorSlotNumber(roleName: string): number | null {
  const trimmed = roleName.trim()
  if (!/^evaluator(\s+\d+)?$/i.test(trimmed)) return null
  return getRoleNumber(trimmed)
}

export function extractSpeechSlotNumber(roleName: string): number | null {
  if (!isSpeechRoleName(roleName)) return null
  return getRoleNumber(roleName)
}

function pluralizeSessions(n: number): string {
  return n === 1 ? '1 session' : `${n} sessions`
}

export function computeMemberImmunity({
  members,
  pastMeetings,
  targetMeetingDate,
  config = DEFAULT_ROLE_PICKER_CONFIG,
}: {
  members: PickerMember[]
  pastMeetings: HistoricalMeeting[]
  targetMeetingDate: string
  config?: RolePickerConfig
}): Record<string, MemberImmunityInfo> {
  const priorMeetings = pastMeetings
    .filter((m) => m.meeting_date < targetMeetingDate)
    .toSorted((a, b) => b.meeting_date.localeCompare(a.meeting_date))

  const result: Record<string, MemberImmunityInfo> = {}

  for (const member of members) {
    let lastIdx = -1
    let lastRoleName: string | null = null
    let lastRoleCategory: string | null = null
    let lastSource: AssignmentSource | null = null
    let lastMeetingDate: string | null = null

    let volunteerIdx = -1
    let volunteerRoleName: string | null = null
    let cooldownIdx = -1
    let cooldownRoleName: string | null = null
    let cooldownSource: AssignmentSource | null = null

    for (let idx = 0; idx < priorMeetings.length; idx++) {
      const meeting = priorMeetings[idx]
      const memberAssignments = meeting.assignments.filter(
        (a) => a.member_id === member.id,
      )
      if (memberAssignments.length === 0) continue

      const first = memberAssignments[0]
      const source: AssignmentSource = first.assignment_source ?? 'volunteer'

      if (lastIdx === -1) {
        lastIdx = idx
        lastRoleName = first.role_name
        lastRoleCategory = normalizeRoleCategory(first.role_name)
        lastSource = source
        lastMeetingDate = meeting.meeting_date
      }

      for (const a of memberAssignments) {
        const s: AssignmentSource = a.assignment_source ?? 'volunteer'
        if (s === 'volunteer' && volunteerIdx === -1) {
          volunteerIdx = idx
          volunteerRoleName = a.role_name
        }
        if ((s === 'random' || s === 'admin') && cooldownIdx === -1) {
          cooldownIdx = idx
          cooldownRoleName = a.role_name
          cooldownSource = s
        }
      }
    }

    const volunteerRemaining =
      volunteerIdx >= 0
        ? Math.max(0, config.volunteerImmunitySessions - volunteerIdx)
        : 0
    const cooldownRemaining =
      cooldownIdx >= 0
        ? Math.max(0, config.randomCooldownSessions - cooldownIdx)
        : 0

    let status: ImmunityStatus = 'eligible'
    let remainingSessions = 0
    let reason: string

    if (volunteerRemaining > 0) {
      status = 'volunteer_immune'
      remainingSessions = volunteerRemaining
      const roleNote = volunteerRoleName ? ` (${volunteerRoleName})` : ''
      reason = `Volunteered recently${roleNote} — immune for ${pluralizeSessions(volunteerRemaining)} left`
    } else if (cooldownRemaining > 0) {
      status = 'cooldown'
      remainingSessions = cooldownRemaining
      const how = cooldownSource === 'random' ? 'Randomly picked' : 'Assigned'
      const roleNote = cooldownRoleName ? ` (${cooldownRoleName})` : ''
      reason = `${how} recently${roleNote} — resting for ${pluralizeSessions(cooldownRemaining)}`
    } else if (lastIdx === -1) {
      reason = 'Eligible — has not held a recent role yet'
    } else {
      const ago = lastIdx + 1
      const roleNote = lastRoleName ? ` (${lastRoleName})` : ''
      reason = `Eligible — last role ${pluralizeSessions(ago)} ago${roleNote}`
    }

    const deliveredSpeechesCount = member.delivered_speeches_count ?? 0
    const isNewcomer = deliveredSpeechesCount < config.newcomerMinSpeeches

    result[member.id] = {
      memberId: member.id,
      status,
      remainingSessions,
      sessionsSinceLastRole: lastIdx === -1 ? Infinity : lastIdx + 1,
      lastRoleName,
      lastRoleCategory,
      lastSource,
      lastMeetingDate,
      deliveredSpeechesCount,
      isNewcomer,
      reason,
    }
  }

  return result
}

function weightedPick(
  candidates: PickerMember[],
  immunityByMember: Record<string, MemberImmunityInfo>,
  rng: () => number,
): PickerMember | null {
  if (candidates.length === 0) return null
  if (candidates.length === 1) return candidates[0]

  const weights = candidates.map((m) => {
    const since = immunityByMember[m.id]?.sessionsSinceLastRole ?? Infinity
    return 1 + Math.min(since, 8)
  })
  const total = weights.reduce((sum, w) => sum + w, 0)
  const raw = rng()
  const clamped = Math.min(Math.max(raw, 0), 0.999999999)
  let threshold = clamped * total

  for (let i = 0; i < candidates.length; i++) {
    threshold -= weights[i]
    if (threshold < 0) return candidates[i]
  }
  return candidates[candidates.length - 1]
}

function pickOldestImmunityGroup(
  candidates: PickerMember[],
  immunityByMember: Record<string, MemberImmunityInfo>,
  slotCategory: string,
  rng: () => number,
): PickerMember | null {
  if (candidates.length === 0) return null

  const minRemaining = Math.min(
    ...candidates.map((m) => immunityByMember[m.id]?.remainingSessions ?? 0),
  )
  const leastImmune = candidates.filter(
    (m) => (immunityByMember[m.id]?.remainingSessions ?? 0) === minRemaining,
  )

  const maxSince = Math.max(
    ...leastImmune.map((m) => {
      const s = immunityByMember[m.id]?.sessionsSinceLastRole ?? Infinity
      return Number.isFinite(s) ? s : Number.MAX_SAFE_INTEGER
    }),
  )
  const oldestGroup = leastImmune.filter((m) => {
    const s = immunityByMember[m.id]?.sessionsSinceLastRole ?? Infinity
    const norm = Number.isFinite(s) ? s : Number.MAX_SAFE_INTEGER
    return norm === maxSince
  })

  const nonRepeat = oldestGroup.filter(
    (m) => immunityByMember[m.id]?.lastRoleCategory !== slotCategory,
  )
  return weightedPick(nonRepeat.length > 0 ? nonRepeat : oldestGroup, immunityByMember, rng)
}

function selectCandidateForSlot({
  slot,
  candidates,
  immunityByMember,
  speechSpeakerByNumber,
  rng,
}: {
  slot: TargetAssignment
  candidates: PickerMember[]
  immunityByMember: Record<string, MemberImmunityInfo>
  speechSpeakerByNumber: Map<number, string>
  rng: () => number
}): DrawSlotResult {
  const slotCategory = normalizeRoleCategory(slot.role_name)
  const highPressure = isHighPressureRole(slot.role_name)
  const evalNum = extractEvaluatorSlotNumber(slot.role_name)
  const pairedSpeakerId = evalNum !== null ? speechSpeakerByNumber.get(evalNum) ?? null : null

  const allowed = pairedSpeakerId
    ? candidates.filter((m) => m.id !== pairedSpeakerId)
    : candidates

  const experienceMatched = highPressure
    ? allowed.filter((m) => !immunityByMember[m.id]?.isNewcomer)
    : allowed

  const eligibleMatched = experienceMatched.filter(
    (m) => immunityByMember[m.id]?.status === 'eligible',
  )

  // Tier 1: Ideal — non-immune, experience-matched, different role family
  const tier1 = eligibleMatched.filter(
    (m) => immunityByMember[m.id]?.lastRoleCategory !== slotCategory,
  )
  if (tier1.length > 0) {
    const picked = weightedPick(tier1, immunityByMember, rng)!
    const isNewcomer = immunityByMember[picked.id]?.isNewcomer ?? false
    return {
      assignmentId: slot.id,
      roleName: slot.role_name,
      memberId: picked.id,
      memberName: picked.full_name?.trim() || 'Member',
      tag: isNewcomer && !highPressure ? 'newcomer_friendly' : 'fair_draw',
      fallbackReason: null,
      isHighPressure: highPressure,
    }
  }

  // Tier 2: Relax repeat-role avoidance (still non-immune & experience-matched)
  if (eligibleMatched.length > 0) {
    const picked = weightedPick(eligibleMatched, immunityByMember, rng)!
    const isNewcomer = immunityByMember[picked.id]?.isNewcomer ?? false
    return {
      assignmentId: slot.id,
      roleName: slot.role_name,
      memberId: picked.id,
      memberName: picked.full_name?.trim() || 'Member',
      tag: isNewcomer && !highPressure ? 'newcomer_friendly' : 'fair_draw',
      fallbackReason: 'repeat_role_relaxed',
      isHighPressure: highPressure,
    }
  }

  // Tier 3: Relax immunity oldest-first (still experience-matched)
  const immuneMatched = experienceMatched.filter(
    (m) => immunityByMember[m.id]?.status !== 'eligible',
  )
  if (immuneMatched.length > 0) {
    const picked = pickOldestImmunityGroup(
      immuneMatched,
      immunityByMember,
      slotCategory,
      rng,
    )!
    return {
      assignmentId: slot.id,
      roleName: slot.role_name,
      memberId: picked.id,
      memberName: picked.full_name?.trim() || 'Member',
      tag: 'immunity_relaxed',
      fallbackReason: 'immunity_relaxed',
      isHighPressure: highPressure,
      warning: `Immunity relaxed for ${slot.role_name} (no non-immune candidates left).`,
    }
  }

  // Tier 4: Last resort — relax newcomer protection on high-pressure roles
  if (highPressure) {
    const eligibleNewcomers = allowed.filter(
      (m) => immunityByMember[m.id]?.status === 'eligible',
    )
    if (eligibleNewcomers.length > 0) {
      const nonRepeat = eligibleNewcomers.filter(
        (m) => immunityByMember[m.id]?.lastRoleCategory !== slotCategory,
      )
      const picked = weightedPick(
        nonRepeat.length > 0 ? nonRepeat : eligibleNewcomers,
        immunityByMember,
        rng,
      )!
      return {
        assignmentId: slot.id,
        roleName: slot.role_name,
        memberId: picked.id,
        memberName: picked.full_name?.trim() || 'Member',
        tag: 'newcomer_relaxed',
        fallbackReason: 'newcomer_relaxed',
        isHighPressure: highPressure,
        warning: `Newcomer assigned to ${slot.role_name} (no experienced members left).`,
      }
    }

    if (allowed.length > 0) {
      const picked = pickOldestImmunityGroup(
        allowed,
        immunityByMember,
        slotCategory,
        rng,
      )!
      return {
        assignmentId: slot.id,
        roleName: slot.role_name,
        memberId: picked.id,
        memberName: picked.full_name?.trim() || 'Member',
        tag: 'newcomer_relaxed',
        fallbackReason: 'newcomer_relaxed',
        isHighPressure: highPressure,
        warning: `Newcomer with immunity assigned to ${slot.role_name} (pool exhausted).`,
      }
    }
  }

  return {
    assignmentId: slot.id,
    roleName: slot.role_name,
    memberId: null,
    memberName: null,
    tag: 'unfilled',
    fallbackReason: null,
    isHighPressure: highPressure,
    warning: `No available active club member left for ${slot.role_name}.`,
  }
}

function buildSpeechSpeakerMap(targetAssignments: TargetAssignment[]): Map<number, string> {
  const map = new Map<number, string>()
  for (const a of targetAssignments) {
    if (!a.member_id) continue
    const speechNum = extractSpeechSlotNumber(a.role_name)
    if (speechNum !== null) {
      map.set(speechNum, a.member_id)
    }
  }
  return map
}

export function drawRoleAssignments({
  targetAssignments,
  members,
  pastMeetings,
  targetMeetingDate,
  unavailableMemberIds = [],
  config = DEFAULT_ROLE_PICKER_CONFIG,
  rng = Math.random,
}: {
  targetAssignments: TargetAssignment[]
  members: PickerMember[]
  pastMeetings: HistoricalMeeting[]
  targetMeetingDate: string
  unavailableMemberIds?: Iterable<string>
  config?: RolePickerConfig
  rng?: () => number
}): DrawResult {
  const immunityByMember = computeMemberImmunity({
    members,
    pastMeetings,
    targetMeetingDate,
    config,
  })

  const alreadyAssignedSet = new Set(
    targetAssignments.map((a) => a.member_id).filter((id): id is string => Boolean(id)),
  )
  const unavailableSet = new Set(unavailableMemberIds)
  const speechSpeakerByNumber = buildSpeechSpeakerMap(targetAssignments)

  const eligibleMembers = members.filter((m) => isEligibleClubMember(m))
  const awayIds: string[] = []
  const assignedIds: string[] = []
  const eligiblePoolIds: string[] = []
  const immuneIds: string[] = []
  const availablePool: PickerMember[] = []

  for (const m of eligibleMembers) {
    if (alreadyAssignedSet.has(m.id)) {
      assignedIds.push(m.id)
      continue
    }
    if (unavailableSet.has(m.id)) {
      awayIds.push(m.id)
      continue
    }
    availablePool.push(m)
    const status = immunityByMember[m.id]?.status ?? 'eligible'
    if (status === 'eligible') {
      eligiblePoolIds.push(m.id)
    } else {
      immuneIds.push(m.id)
    }
  }

  const openNonSpeechSlots = targetAssignments.filter(
    (a) => !a.member_id && !isSpeechRoleName(a.role_name),
  )

  // Process high-pressure roles first so experienced members aren't used up on approachable slots
  const processingOrder = [
    ...openNonSpeechSlots.filter((s) => isHighPressureRole(s.role_name)),
    ...openNonSpeechSlots.filter((s) => !isHighPressureRole(s.role_name)),
  ]

  const pickedMemberIds = new Set<string>()
  const resultByAssignmentId = new Map<string, DrawSlotResult>()
  const warnings: string[] = []

  for (const slot of processingOrder) {
    const remainingCandidates = availablePool.filter((m) => !pickedMemberIds.has(m.id))
    const picked = selectCandidateForSlot({
      slot,
      candidates: remainingCandidates,
      immunityByMember,
      speechSpeakerByNumber,
      rng,
    })
    if (picked.memberId) {
      pickedMemberIds.add(picked.memberId)
    }
    if (picked.warning) {
      warnings.push(picked.warning)
    }
    resultByAssignmentId.set(slot.id, picked)
  }

  // Return results in original agenda order
  const slots = openNonSpeechSlots.map((s) => resultByAssignmentId.get(s.id)!)

  return {
    slots,
    immunityByMember,
    eligiblePoolIds,
    immuneIds,
    awayIds,
    assignedIds,
    warnings,
  }
}

export function rerollSingleSlot({
  currentSlots,
  slotAssignmentId,
  targetAssignments,
  members,
  pastMeetings,
  targetMeetingDate,
  unavailableMemberIds = [],
  config = DEFAULT_ROLE_PICKER_CONFIG,
  rng = Math.random,
}: {
  currentSlots: DrawSlotResult[]
  slotAssignmentId: string
  targetAssignments: TargetAssignment[]
  members: PickerMember[]
  pastMeetings: HistoricalMeeting[]
  targetMeetingDate: string
  unavailableMemberIds?: Iterable<string>
  config?: RolePickerConfig
  rng?: () => number
}): DrawSlotResult[] {
  const targetSlot = targetAssignments.find((a) => a.id === slotAssignmentId)
  if (!targetSlot || targetSlot.member_id || isSpeechRoleName(targetSlot.role_name)) {
    return currentSlots
  }

  const currentSlot = currentSlots.find((s) => s.assignmentId === slotAssignmentId)
  const previousMemberId = currentSlot?.memberId ?? null

  const immunityByMember = computeMemberImmunity({
    members,
    pastMeetings,
    targetMeetingDate,
    config,
  })

  const alreadyAssignedSet = new Set(
    targetAssignments.map((a) => a.member_id).filter((id): id is string => Boolean(id)),
  )
  const lockedSiblingIds = new Set(
    currentSlots
      .filter((s) => s.assignmentId !== slotAssignmentId && s.memberId)
      .map((s) => s.memberId as string),
  )
  const unavailableSet = new Set(unavailableMemberIds)
  const speechSpeakerByNumber = buildSpeechSpeakerMap(targetAssignments)

  const baseCandidates = members.filter(
    (m) =>
      isEligibleClubMember(m) &&
      !alreadyAssignedSet.has(m.id) &&
      !lockedSiblingIds.has(m.id) &&
      !unavailableSet.has(m.id),
  )

  const alternativeCandidates = previousMemberId
    ? baseCandidates.filter((m) => m.id !== previousMemberId)
    : baseCandidates

  const candidates =
    alternativeCandidates.length > 0 ? alternativeCandidates : baseCandidates

  const nextPick = selectCandidateForSlot({
    slot: targetSlot,
    candidates,
    immunityByMember,
    speechSpeakerByNumber,
    rng,
  })

  if (previousMemberId && alternativeCandidates.length === 0 && nextPick.memberId === previousMemberId) {
    nextPick.warning =
      nextPick.warning ?? 'No other available member left to swap into this role.'
  }

  return currentSlots.map((s) => (s.assignmentId === slotAssignmentId ? nextPick : s))
}
