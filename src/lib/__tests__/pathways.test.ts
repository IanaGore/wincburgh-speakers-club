import { describe, expect, it } from 'vitest'
import {
  GENERAL_PATHWAY_CODE,
  GENERAL_PATHWAY_LABEL,
  computePathwaySummary,
  getPathwayLabel,
  isAdvancedCode,
  isFoundationCode,
  isValidPathwayCode,
  normalizePathwayCode,
} from '../pathways'

describe('pathways helpers', () => {
  it('validates and normalizes ASC pathway codes', () => {
    expect(isValidPathwayCode('F1')).toBe(true)
    expect(isValidPathwayCode('A5')).toBe(true)
    expect(isValidPathwayCode('f1')).toBe(false)
    expect(isValidPathwayCode('Z9')).toBe(false)

    expect(normalizePathwayCode('  f2  ')).toBe('F2')
    expect(normalizePathwayCode('a3')).toBe('A3')
    expect(normalizePathwayCode('')).toBeNull()
    expect(normalizePathwayCode('GENERAL')).toBeNull()

    expect(isFoundationCode('f1')).toBe(true)
    expect(isFoundationCode('A1')).toBe(false)
    expect(isAdvancedCode('a4')).toBe(true)
    expect(isAdvancedCode('F4')).toBe(false)
  })

  it('formats labels for ASC codes, general speeches, and legacy strings', () => {
    expect(getPathwayLabel('f1')).toBe('F1 — Public Speaking Cheat Sheet')
    expect(getPathwayLabel(GENERAL_PATHWAY_CODE)).toBe(GENERAL_PATHWAY_LABEL)
    expect(getPathwayLabel('Dynamic Leadership')).toBe('Dynamic Leadership')
    expect(getPathwayLabel('   ')).toBe('—')
  })

  it('completes Foundation levels only upon delivery, never while planned', () => {
    const summary = computePathwaySummary(
      [
        { id: 's1', title: 'Future F1', pathway: 'F1', speech_date: '2026-12-20', status: 'planned' },
        { id: 's2', title: 'Delivered F2', pathway: 'F2', speech_date: '2026-11-01', status: 'delivered' },
      ],
      [],
      '2026-12-07',
    )

    const f1 = summary.find(i => i.code === 'F1')!
    const f2 = summary.find(i => i.code === 'F2')!
    expect(f1.completed).toBe(false)
    expect(f1.attemptCount).toBe(1)
    expect(f1.latestOutcome).toBe('planned')

    expect(f2.completed).toBe(true)
    expect(f2.primaryTitle).toBe('Delivered F2')
    expect(f2.completedAt).toBe('2026-11-01')
  })

  it('requires Passed for Advanced levels and supports unlimited repeat attempts', () => {
    const summary = computePathwaySummary(
      [
        { id: 'a1-1', title: 'First A1', pathway: 'A1', speech_date: '2026-10-01', status: 'delivered' },
        { id: 'a3-1', title: 'Attempt 1', pathway: 'A3', speech_date: '2026-09-01', status: 'passed', evaluation_outcome: 'passed' },
        { id: 'a3-2', title: 'Attempt 2', pathway: 'A3', speech_date: '2026-10-01', status: 'retry', evaluation_outcome: 'retry' },
        { id: 'a3-3', title: 'Attempt 3', pathway: 'A3', speech_date: '2026-12-20', status: 'planned' },
        { id: 'a2-1', title: 'Retry Only', pathway: 'A2', speech_date: '2026-11-05', status: 'retry', evaluation_outcome: 'retry' },
      ],
      [],
      '2026-12-07',
    )

    const a1 = summary.find(i => i.code === 'A1')!
    const a2 = summary.find(i => i.code === 'A2')!
    const a3 = summary.find(i => i.code === 'A3')!

    expect(a1.completed).toBe(false)
    expect(a2.completed).toBe(false)
    expect(a2.latestOutcome).toBe('retry')

    // Earlier pass is never overwritten by later retry or planned revisit
    expect(a3.completed).toBe(true)
    expect(a3.attemptCount).toBe(3)
    expect(a3.primaryTitle).toBe('Attempt 1')
    expect(a3.completedAt).toBe('2026-09-01')
  })
})
