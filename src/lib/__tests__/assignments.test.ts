import { describe, expect, it } from 'vitest'
import { compareRoleNamesNaturally, groupAssignments, sortAssignments } from '../assignments'

describe('groupAssignments', () => {
  it('pairs numbered speeches and evaluators while preserving other roles', () => {
    const speech = { role_name: 'Speech 1' }
    const evaluator = { role_name: 'Evaluator 1' }
    const other = { role_name: 'Chair' }

    expect(groupAssignments([other, evaluator, speech])).toEqual({
      pairs: [{ speech, evaluator }],
      unpaired: [],
      others: [other],
    })
  })
})

describe('compareRoleNamesNaturally', () => {
  it('orders numbered roles numerically rather than lexicographically', () => {
    const names = ['Topic Taker 10', 'Topic Taker 2', 'Judge 3', 'Topic Taker 1', 'Judge 1']
    expect([...names].sort(compareRoleNamesNaturally)).toEqual([
      'Judge 1',
      'Judge 3',
      'Topic Taker 1',
      'Topic Taker 2',
      'Topic Taker 10',
    ])
  })
})

describe('sortAssignments', () => {
  it('respects explicit sort_order without mutating input', () => {
    const input = [
      { id: 'c', role_name: 'Topics Chair', sort_order: 2 },
      { id: 'a', role_name: 'Chairperson', sort_order: 0 },
      { id: 'b', role_name: 'Speech 1', sort_order: 1 },
    ]
    const result = sortAssignments(input)

    expect(result.map((r) => r.id)).toEqual(['a', 'b', 'c'])
    expect(input.map((r) => r.id)).toEqual(['c', 'a', 'b'])
  })

  it('places rows missing sort_order after ordered rows using natural name fallback', () => {
    const input = [
      { id: '4', role_name: 'Topic Taker 10', sort_order: null },
      { id: '2', role_name: 'Topic Taker 2', sort_order: null },
      { id: '1', role_name: 'Chairperson', sort_order: 0 },
      { id: '3', role_name: 'Topic Taker 1', sort_order: undefined },
    ]

    expect(sortAssignments(input).map((r) => r.role_name)).toEqual([
      'Chairperson',
      'Topic Taker 1',
      'Topic Taker 2',
      'Topic Taker 10',
    ])
  })
})
