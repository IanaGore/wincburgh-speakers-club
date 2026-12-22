import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ROLE_PICKER_CONFIG,
  computeMemberImmunity,
  drawRoleAssignments,
  getRoleResourceSlug,
  isEligibleClubMember,
  isHighPressureRole,
  normalizeRoleCategory,
  rerollSingleSlot,
  type HistoricalMeeting,
  type PickerMember,
  type TargetAssignment,
} from '../role-picker'

function makeRng(values: number[]): () => number {
  let i = 0
  return () => {
    const val = values[i % values.length]
    i += 1
    return val
  }
}

function makeMember(
  id: string,
  name: string,
  overrides: Partial<PickerMember> = {},
): PickerMember {
  return {
    id,
    full_name: name,
    is_active: true,
    club_roles: ['Member'],
    delivered_speeches_count: 5,
    ...overrides,
  }
}

describe('role-picker helpers', () => {
  it('normalizes role families and resource slugs accurately', () => {
    expect(normalizeRoleCategory('Evaluator 1')).toBe('evaluator')
    expect(normalizeRoleCategory('Evaluator 2')).toBe('evaluator')
    expect(normalizeRoleCategory('General Evaluator')).toBe('general-evaluator')
    expect(normalizeRoleCategory('Table Topics Chair')).toBe('topics-chair')
    expect(normalizeRoleCategory('Topics Chair')).toBe('topics-chair')
    expect(normalizeRoleCategory('Timekeeper')).toBe('timekeeper')
    expect(normalizeRoleCategory('Chairperson')).toBe('chairperson')
    expect(normalizeRoleCategory('Warm-Up Lead')).toBe('warm-up-lead')

    expect(getRoleResourceSlug('Evaluator 2')).toBe('evaluator')
    expect(getRoleResourceSlug('Speech 1')).toBe('speaker')
    expect(getRoleResourceSlug('General Evaluator')).toBe('general-evaluator')
    expect(getRoleResourceSlug('Custom Helper')).toBeNull()

    expect(isHighPressureRole('Chairperson')).toBe(true)
    expect(isHighPressureRole('Evaluator 1')).toBe(true)
    expect(isHighPressureRole('General Evaluator')).toBe(true)
    expect(isHighPressureRole('Timekeeper')).toBe(false)
    expect(isHighPressureRole('Topics Chair')).toBe(false)
  })

  it('excludes inactive accounts and Guest-only profiles', () => {
    expect(isEligibleClubMember(makeMember('m1', 'Alice'))).toBe(true)
    expect(isEligibleClubMember(makeMember('m2', 'Bob', { club_roles: ['President', 'Member'] }))).toBe(true)
    expect(isEligibleClubMember(makeMember('m3', 'Guest', { club_roles: ['Guest'] }))).toBe(false)
    expect(isEligibleClubMember(makeMember('m4', 'Empty', { club_roles: [] }))).toBe(false)
    expect(isEligibleClubMember(makeMember('m5', 'Inactive', { is_active: false }))).toBe(false)
  })
})

describe('computeMemberImmunity', () => {
  const pastMeetings: HistoricalMeeting[] = [
    {
      id: 'past-1',
      meeting_date: '2026-06-15',
      assignments: [
        { member_id: 'vol-recent', role_name: 'Timekeeper', assignment_source: 'volunteer' },
        { member_id: 'rand-recent', role_name: 'Topics Chair', assignment_source: 'random' },
      ],
    },
    {
      id: 'past-2',
      meeting_date: '2026-06-01',
      assignments: [
        { member_id: 'vol-older', role_name: 'Evaluator 1', assignment_source: 'volunteer' },
        { member_id: 'rand-older', role_name: 'Timekeeper', assignment_source: 'random' },
      ],
    },
    {
      id: 'past-3',
      meeting_date: '2026-05-18',
      assignments: [
        { member_id: 'vol-expired', role_name: 'Chairperson', assignment_source: 'volunteer' },
      ],
    },
  ]

  const members = [
    makeMember('vol-recent', 'Vol Recent'),
    makeMember('vol-older', 'Vol Older'),
    makeMember('vol-expired', 'Vol Expired'),
    makeMember('rand-recent', 'Rand Recent'),
    makeMember('rand-older', 'Rand Older'),
    makeMember('never', 'Never Assigned'),
  ]

  it('grants X sessions of volunteer immunity vs 1-session random cooldown', () => {
    const map = computeMemberImmunity({
      members,
      pastMeetings,
      targetMeetingDate: '2026-06-29',
      config: {
        volunteerImmunitySessions: 2,
        randomCooldownSessions: 1,
        newcomerMinSpeeches: 2,
      },
    })

    // Volunteered at most recent meeting (idx=0) -> 2 sessions remaining
    expect(map['vol-recent'].status).toBe('volunteer_immune')
    expect(map['vol-recent'].remainingSessions).toBe(2)

    // Volunteered 2nd most recent meeting (idx=1) -> 1 session remaining
    expect(map['vol-older'].status).toBe('volunteer_immune')
    expect(map['vol-older'].remainingSessions).toBe(1)

    // Volunteered 3 meetings ago (idx=2) -> eligible again
    expect(map['vol-expired'].status).toBe('eligible')
    expect(map['vol-expired'].remainingSessions).toBe(0)

    // Randomly picked at most recent meeting (idx=0) -> 1 session cooldown
    expect(map['rand-recent'].status).toBe('cooldown')
    expect(map['rand-recent'].remainingSessions).toBe(1)

    // Randomly picked 2 meetings ago (idx=1) -> eligible again
    expect(map['rand-older'].status).toBe('eligible')
    expect(map['rand-older'].remainingSessions).toBe(0)

    expect(map['never'].status).toBe('eligible')
    expect(map['never'].sessionsSinceLastRole).toBe(Infinity)
  })
})

describe('drawRoleAssignments', () => {
  it('fills only open non-speech roles and excludes guests, inactive, assigned, and away members', () => {
    const members = [
      makeMember('eligible-1', 'Alice'),
      makeMember('speaker-1', 'Bob'),
      makeMember('away-1', 'Carol'),
      makeMember('guest-1', 'Dan', { club_roles: ['Guest'] }),
      makeMember('inactive-1', 'Eve', { is_active: false }),
    ]

    const targetAssignments: TargetAssignment[] = [
      { id: 's1', role_name: 'Speech 1', member_id: 'speaker-1' },
      { id: 's2', role_name: 'Speech 2', member_id: null },
      { id: 'tk', role_name: 'Timekeeper', member_id: null },
    ]

    const result = drawRoleAssignments({
      targetAssignments,
      members,
      pastMeetings: [],
      targetMeetingDate: '2026-07-01',
      unavailableMemberIds: ['away-1'],
      rng: makeRng([0.1]),
    })

    // Speech 2 must NOT be included
    expect(result.slots).toHaveLength(1)
    expect(result.slots[0].assignmentId).toBe('tk')
    expect(result.slots[0].memberId).toBe('eligible-1')
    expect(result.awayIds).toEqual(['away-1'])
    expect(result.assignedIds).toEqual(['speaker-1'])
  })

  it('protects newcomers from high-pressure roles even when Timekeeper appears first in agenda', () => {
    const members = [
      makeMember('new-1', 'Sam Newcomer', { delivered_speeches_count: 0 }),
      makeMember('exp-1', 'Priya Experienced', { delivered_speeches_count: 4 }),
      makeMember('exp-2', 'David Experienced', { delivered_speeches_count: 3 }),
    ]

    const targetAssignments: TargetAssignment[] = [
      { id: 'tk', role_name: 'Timekeeper', member_id: null },
      { id: 'chair', role_name: 'Chairperson', member_id: null },
      { id: 'eval1', role_name: 'Evaluator 1', member_id: null },
    ]

    const result = drawRoleAssignments({
      targetAssignments,
      members,
      pastMeetings: [],
      targetMeetingDate: '2026-07-01',
      config: DEFAULT_ROLE_PICKER_CONFIG,
      rng: makeRng([0.0]),
    })

    const byId = Object.fromEntries(result.slots.map((s) => [s.assignmentId, s]))
    expect(byId.chair.memberId).not.toBe('new-1')
    expect(byId.eval1.memberId).not.toBe('new-1')
    expect(byId.tk.memberId).toBe('new-1')
    expect(byId.tk.tag).toBe('newcomer_friendly')
  })

  it('avoids repeat role family when alternatives exist', () => {
    const members = [
      makeMember('m1', 'Alice'),
      makeMember('m2', 'Bob'),
    ]
    const pastMeetings: HistoricalMeeting[] = [
      {
        id: 'p1',
        meeting_date: '2026-06-01',
        assignments: [],
      },
      {
        id: 'p2',
        meeting_date: '2026-05-15',
        assignments: [],
      },
      {
        id: 'p3',
        meeting_date: '2026-05-01',
        assignments: [
          { member_id: 'm1', role_name: 'Evaluator 1', assignment_source: 'volunteer' },
          { member_id: 'm2', role_name: 'Timekeeper', assignment_source: 'volunteer' },
        ],
      },
    ]

    const targetAssignments: TargetAssignment[] = [
      { id: 'e2', role_name: 'Evaluator 2', member_id: null },
      { id: 'tk', role_name: 'Timekeeper', member_id: null },
    ]

    const result = drawRoleAssignments({
      targetAssignments,
      members,
      pastMeetings,
      targetMeetingDate: '2026-07-01',
      rng: makeRng([0.0]),
    })

    const byId = Object.fromEntries(result.slots.map((s) => [s.assignmentId, s]))
    // m1 was Evaluator last time -> should NOT get Evaluator 2
    expect(byId.e2.memberId).toBe('m2')
    expect(byId.tk.memberId).toBe('m1')
    expect(byId.e2.fallbackReason).toBeNull()
  })

  it('weights overdue members higher than recently active members', () => {
    const members = [
      makeMember('recent', 'Recent'),
      makeMember('overdue', 'Overdue'),
    ]
    const pastMeetings: HistoricalMeeting[] = [
      { id: 'm1', meeting_date: '2026-06-20', assignments: [] },
      { id: 'm2', meeting_date: '2026-06-13', assignments: [] },
      {
        id: 'm3',
        meeting_date: '2026-06-06',
        assignments: [{ member_id: 'recent', role_name: 'Topics Chair', assignment_source: 'volunteer' }],
      },
      { id: 'm4', meeting_date: '2026-05-30', assignments: [] },
      { id: 'm5', meeting_date: '2026-05-23', assignments: [] },
      { id: 'm6', meeting_date: '2026-05-16', assignments: [] },
      { id: 'm7', meeting_date: '2026-05-09', assignments: [] },
      {
        id: 'm8',
        meeting_date: '2026-05-02',
        assignments: [{ member_id: 'overdue', role_name: 'Topics Chair', assignment_source: 'volunteer' }],
      },
    ]
    const target: TargetAssignment[] = [{ id: 'tk', role_name: 'Timekeeper', member_id: null }]

    // recent: sessionsSinceLastRole=3 -> weight 4; overdue: sessionsSinceLastRole=8 -> weight 9 (total 13)
    let overduePicks = 0
    for (let i = 0; i < 100; i++) {
      const r = i / 100
      const res = drawRoleAssignments({
        targetAssignments: target,
        members,
        pastMeetings,
        targetMeetingDate: '2026-07-01',
        rng: () => r,
      })
      if (res.slots[0].memberId === 'overdue') overduePicks += 1
    }
    expect(overduePicks).toBeGreaterThan(60)
    expect(overduePicks).toBeLessThan(80)
  })

  it('relaxes immunity oldest-first when non-immune pool is exhausted, and leaves excess slots unfilled', () => {
    const members = [
      makeMember('imm-2', 'Very Recent Vol'),
      makeMember('imm-1', 'Older Vol'),
    ]
    const pastMeetings: HistoricalMeeting[] = [
      {
        id: 'p1',
        meeting_date: '2026-06-20',
        assignments: [{ member_id: 'imm-2', role_name: 'Timekeeper', assignment_source: 'volunteer' }],
      },
      {
        id: 'p2',
        meeting_date: '2026-06-06',
        assignments: [{ member_id: 'imm-1', role_name: 'Topics Chair', assignment_source: 'volunteer' }],
      },
    ]
    const targetAssignments: TargetAssignment[] = [
      { id: 'c1', role_name: 'Chairperson', member_id: null },
      { id: 'tk', role_name: 'Timekeeper', member_id: null },
      { id: 'tc', role_name: 'Topics Chair', member_id: null },
    ]

    const result = drawRoleAssignments({
      targetAssignments,
      members,
      pastMeetings,
      targetMeetingDate: '2026-07-01',
      config: { volunteerImmunitySessions: 2, randomCooldownSessions: 1, newcomerMinSpeeches: 2 },
      rng: makeRng([0.0]),
    })

    const byId = Object.fromEntries(result.slots.map((s) => [s.assignmentId, s]))
    // High-pressure slot processed first -> picks imm-1 (1 session remaining < 2 sessions remaining)
    expect(byId.c1.memberId).toBe('imm-1')
    expect(byId.c1.tag).toBe('immunity_relaxed')
    expect(byId.c1.fallbackReason).toBe('immunity_relaxed')

    // Second slot gets imm-2
    expect(byId.tk.memberId).toBe('imm-2')
    expect(byId.tk.tag).toBe('immunity_relaxed')

    // Third slot has nobody left
    expect(byId.tc.memberId).toBeNull()
    expect(byId.tc.tag).toBe('unfilled')
    expect(result.warnings.length).toBeGreaterThanOrEqual(3)
  })

  it('rerollSingleSlot changes only the requested slot and respects locked siblings', () => {
    const members = [
      makeMember('m1', 'Alice'),
      makeMember('m2', 'Bob'),
      makeMember('m3', 'Carol'),
    ]
    const targetAssignments: TargetAssignment[] = [
      { id: 'tk', role_name: 'Timekeeper', member_id: null },
      { id: 'tc', role_name: 'Topics Chair', member_id: null },
    ]

    const initial = [
      {
        assignmentId: 'tk',
        roleName: 'Timekeeper',
        memberId: 'm1',
        memberName: 'Alice',
        tag: 'fair_draw' as const,
        fallbackReason: null,
        isHighPressure: false,
      },
      {
        assignmentId: 'tc',
        roleName: 'Topics Chair',
        memberId: 'm2',
        memberName: 'Bob',
        tag: 'fair_draw' as const,
        fallbackReason: null,
        isHighPressure: false,
      },
    ]

    const updated = rerollSingleSlot({
      currentSlots: initial,
      slotAssignmentId: 'tk',
      targetAssignments,
      members,
      pastMeetings: [],
      targetMeetingDate: '2026-07-01',
      rng: makeRng([0.0]),
    })

    // Sibling slot stays untouched
    expect(updated[1]).toEqual(initial[1])
    // Target slot picks the only other unused candidate (m3)
    expect(updated[0].memberId).toBe('m3')
  })
})
