import { describe, expect, it } from 'vitest'
import {
  GENERAL_PATHWAY_CODE,
  GENERAL_PATHWAY_LABEL,
  computePathwaySummary,
  computeTrackProgress,
  getPathwayLabel,
  getPathwayOptGroups,
  isAdvancedCode,
  isAppliedCode,
  isDiplomaCode,
  isDiplomaMandatoryCode,
  isDiplomaOptionalCode,
  isFoundationCode,
  isValidPathwayCode,
  normalizePathwayCode,
  requiresEvaluatorPass,
} from '../pathways'

describe('pathways helpers', () => {
  it('validates and normalizes all 23 ASC pathway codes', () => {
    expect(isValidPathwayCode('F1')).toBe(true)
    expect(isValidPathwayCode('A5')).toBe(true)
    expect(isValidPathwayCode('DM1')).toBe(true)
    expect(isValidPathwayCode('DO4')).toBe(true)
    expect(isValidPathwayCode('AP6')).toBe(true)
    expect(isValidPathwayCode('f1')).toBe(false)
    expect(isValidPathwayCode('Z9')).toBe(false)

    expect(normalizePathwayCode('  f2  ')).toBe('F2')
    expect(normalizePathwayCode('dm3')).toBe('DM3')
    expect(normalizePathwayCode('ap1')).toBe('AP1')
    expect(normalizePathwayCode('')).toBeNull()
    expect(normalizePathwayCode('GENERAL')).toBeNull()

    expect(isFoundationCode('f1')).toBe(true)
    expect(isFoundationCode('A1')).toBe(false)
    expect(isAdvancedCode('a4')).toBe(true)
    expect(isDiplomaCode('DM2')).toBe(true)
    expect(isDiplomaMandatoryCode('DM2')).toBe(true)
    expect(isDiplomaOptionalCode('DO1')).toBe(true)
    expect(isAppliedCode('AP3')).toBe(true)

    expect(requiresEvaluatorPass('F1')).toBe(false)
    expect(requiresEvaluatorPass('AP1')).toBe(false)
    expect(requiresEvaluatorPass('A1')).toBe(true)
    expect(requiresEvaluatorPass('DM1')).toBe(true)
    expect(requiresEvaluatorPass('DO4')).toBe(true)
  })

  it('exposes shared optgroups covering all four ASC speaking pathways', () => {
    const groups = getPathwayOptGroups()
    expect(groups).toHaveLength(5)
    const totalCodes = groups.reduce((acc, g) => acc + g.options.length, 0)
    expect(totalCodes).toBe(23)
  })

  it('formats labels for ASC codes, general speeches, and legacy strings', () => {
    expect(getPathwayLabel('f1')).toBe('F1 — Public Speaking Cheat Sheet')
    expect(getPathwayLabel('dm3')).toBe('DM3 — Using Presentation Aids')
    expect(getPathwayLabel('do4')).toBe('DO4 — Prepared Speaking Without Notes')
    expect(getPathwayLabel('ap1')).toBe('AP1 — Applied Speech 1')
    expect(getPathwayLabel(GENERAL_PATHWAY_CODE)).toBe(GENERAL_PATHWAY_LABEL)
    expect(getPathwayLabel('Dynamic Leadership')).toBe('Dynamic Leadership')
    expect(getPathwayLabel('   ')).toBe('—')
  })

  it('completes Foundation levels only upon delivery, never while planned', () => {
    const summary = computePathwaySummary(
      [
        { id: 's1', title: 'Future F1', pathway: 'F1', speech_date: '2026-12-30', status: 'planned' },
        { id: 's2', title: 'Delivered F2', pathway: 'F2', speech_date: '2026-11-01', status: 'delivered' },
      ],
      [],
      '2026-12-22',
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

  it('requires Passed for Achievement and Diploma levels and supports repeat attempts', () => {
    const summary = computePathwaySummary(
      [
        { id: 'a1-1', title: 'First A1', pathway: 'A1', speech_date: '2026-10-01', status: 'delivered' },
        { id: 'a3-1', title: 'Attempt 1', pathway: 'A3', speech_date: '2026-09-01', status: 'passed', evaluation_outcome: 'passed' },
        { id: 'a3-2', title: 'Attempt 2', pathway: 'A3', speech_date: '2026-10-01', status: 'retry', evaluation_outcome: 'retry' },
        { id: 'dm1-1', title: 'Impromptu Draft', pathway: 'DM1', speech_date: '2026-11-01', status: 'delivered' },
        { id: 'dm2-1', title: 'External Talk', pathway: 'DM2', speech_date: '2026-11-10', status: 'passed', evaluation_outcome: 'passed' },
      ],
      [],
      '2026-12-22',
    )

    expect(summary.find(i => i.code === 'A1')!.completed).toBe(false)
    expect(summary.find(i => i.code === 'A3')!.completed).toBe(true)
    expect(summary.find(i => i.code === 'A3')!.primaryTitle).toBe('Attempt 1')
    expect(summary.find(i => i.code === 'DM1')!.completed).toBe(false)
    expect(summary.find(i => i.code === 'DM2')!.completed).toBe(true)
  })

  it('requires 3 mandatory + 2 of 4 optional speeches to complete Diploma', () => {
    const makeManual = (codes: string[]) =>
      codes.map(code => ({
        pathway_code: code,
        completed: true,
        completed_at: '2025-05-01',
        speech_title: `Speech ${code}`,
      }))

    const fAndA = ['F1', 'F2', 'F3', 'F4', 'F5', 'A1', 'A2', 'A3', 'A4', 'A5']

    // 3 mandatory + 1 optional = NOT complete
    const partial1 = computeTrackProgress(
      computePathwaySummary([], makeManual([...fAndA, 'DM1', 'DM2', 'DM3', 'DO1']), '2026-12-22'),
    )
    expect(partial1.diploma.mandatoryDone).toBe(3)
    expect(partial1.diploma.optionalDone).toBe(1)
    expect(partial1.diploma.done).toBe(4)
    expect(partial1.diploma.completed).toBe(false)
    expect(partial1.activeTier).toBe('diploma')

    // 2 mandatory + 4 optional = NOT complete
    const partial2 = computeTrackProgress(
      computePathwaySummary(
        [],
        makeManual([...fAndA, 'DM1', 'DM2', 'DO1', 'DO2', 'DO3', 'DO4']),
        '2026-12-22',
      ),
    )
    expect(partial2.diploma.mandatoryDone).toBe(2)
    expect(partial2.diploma.optionalDone).toBe(4)
    expect(partial2.diploma.done).toBe(4)
    expect(partial2.diploma.completed).toBe(false)
    expect(partial2.nextMilestone?.code).toBe('DM3')

    // 3 mandatory + 2 optional = COMPLETE -> moves activeTier to applied
    const complete = computeTrackProgress(
      computePathwaySummary(
        [],
        makeManual([...fAndA, 'DM1', 'DM2', 'DM3', 'DO1', 'DO3']),
        '2026-12-22',
      ),
    )
    expect(complete.diploma.completed).toBe(true)
    expect(complete.diploma.done).toBe(5)
    expect(complete.activeTier).toBe('applied')
    expect(complete.nextMilestone?.code).toBe('AP1')
  })

  it('completes Applied Public Speaking only when delivered AND confirmed by audience', () => {
    const summary = computePathwaySummary(
      [
        {
          id: 'ap1',
          title: 'Pending Applied',
          pathway: 'AP1',
          speech_date: '2026-11-01',
          status: 'delivered',
          applied_purpose: 'persuade',
          applied_audience_confirmed: 'pending',
        },
        {
          id: 'ap2',
          title: 'Confirmed Applied',
          pathway: 'AP2',
          speech_date: '2026-11-15',
          status: 'delivered',
          applied_purpose: 'inform',
          applied_audience_confirmed: 'confirmed',
        },
      ],
      [],
      '2026-12-22',
    )

    expect(summary.find(i => i.code === 'AP1')!.completed).toBe(false)
    expect(summary.find(i => i.code === 'AP2')!.completed).toBe(true)
    expect(summary.find(i => i.code === 'AP2')!.primaryPurpose).toBe('inform')
  })
})
