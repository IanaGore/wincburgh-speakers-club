function getRoleNumber(name: string): number | null {
  const match = name.match(/(\d+)$/)
  return match ? Number(match[1]) : null
}

function splitRoleName(name: string): { base: string; num: number | null } {
  const trimmed = name.trim()
  const match = trimmed.match(/^(.*?)(\d+)$/)
  if (!match) return { base: trimmed.toLowerCase(), num: null }
  return { base: match[1].trim().toLowerCase(), num: Number(match[2]) }
}

/**
 * Compares two role names naturally so numbered roles order numerically
 * (e.g. "Judge 2" before "Judge 10", "Topic Taker 1" before "Topic Taker 2").
 */
export function compareRoleNamesNaturally(a: string, b: string): number {
  const pa = splitRoleName(a)
  const pb = splitRoleName(b)
  const baseCmp = pa.base.localeCompare(pb.base)
  if (baseCmp !== 0) return baseCmp
  if (pa.num !== null && pb.num !== null) {
    if (pa.num !== pb.num) return pa.num - pb.num
  } else if (pa.num !== null) {
    return 1
  } else if (pb.num !== null) {
    return -1
  }
  return a.trim().toLowerCase().localeCompare(b.trim().toLowerCase())
}

/**
 * Returns a new array of meeting assignments ordered by explicit `sort_order`,
 * falling back to natural role name order, `created_at`, and `id`.
 */
export function sortAssignments<
  T extends {
    id?: string
    role_name: string
    sort_order?: number | null
    created_at?: string | null
  },
>(assignments: readonly T[]): T[] {
  return [...assignments].sort((a, b) => {
    const aOrder =
      typeof a.sort_order === 'number' && Number.isFinite(a.sort_order)
        ? a.sort_order
        : Number.MAX_SAFE_INTEGER
    const bOrder =
      typeof b.sort_order === 'number' && Number.isFinite(b.sort_order)
        ? b.sort_order
        : Number.MAX_SAFE_INTEGER
    if (aOrder !== bOrder) return aOrder - bOrder

    const nameCmp = compareRoleNamesNaturally(a.role_name, b.role_name)
    if (nameCmp !== 0) return nameCmp

    if (a.created_at && b.created_at) {
      const timeCmp = a.created_at.localeCompare(b.created_at)
      if (timeCmp !== 0) return timeCmp
    }

    if (a.id && b.id) {
      return a.id.localeCompare(b.id)
    }
    return 0
  })
}

export function groupAssignments<T extends { role_name: string }>(assignments: T[]) {
  const speeches = assignments.filter(assignment => assignment.role_name.startsWith('Speech'))
  const evaluators = assignments.filter(assignment => assignment.role_name.startsWith('Evaluator'))
  const others = assignments.filter(assignment =>
    !assignment.role_name.startsWith('Speech') && !assignment.role_name.startsWith('Evaluator'))
  const pairs = speeches.map(speech => ({
    speech,
    evaluator: evaluators.find(evaluator =>
      getRoleNumber(evaluator.role_name) === getRoleNumber(speech.role_name)) ?? null,
  }))
  const unpaired = evaluators.filter(evaluator => !speeches.some(speech =>
    getRoleNumber(speech.role_name) === getRoleNumber(evaluator.role_name)))

  return { pairs, unpaired, others }
}
