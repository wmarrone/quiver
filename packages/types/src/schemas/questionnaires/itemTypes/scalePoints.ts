/** Shared scale bounds and point-label checks for plain scales and named definitions. */

const MAX_SCALE_POINTS = 11

export function scaleBoundsIssue(min: number, max: number, step: number): string | null {
  if (!Number.isInteger(step) || step <= 0) return 'scale step must be a positive integer'
  if (!Number.isInteger(min) || !Number.isInteger(max) || max <= min) {
    return 'scale max must be greater than min'
  }
  return null
}

/** Point count, only after step is a positive integer and max is greater than min. */
export function scalePointCount(min: number, max: number, step: number): number | null {
  if (scaleBoundsIssue(min, max, step) != null) return null
  const count = Math.floor((max - min) / step) + 1
  if (!Number.isSafeInteger(count) || count < 2 || count > MAX_SCALE_POINTS) return null
  return count
}

export function scalePointValues(min: number, max: number, step: number): number[] | null {
  const count = scalePointCount(min, max, step)
  if (count == null) return null
  const points: number[] = []
  for (let i = 0; i < count; i++) points.push(min + i * step)
  return points
}

export function ownPointLabel(raw: unknown, point: number): string | undefined {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const value = Object.getOwnPropertyDescriptor(raw, String(point))?.value
  return typeof value === 'string' ? value : undefined
}

/**
 * Rejects bad bounds before any point walk. Reads own keys of the raw label
 * object, so an own `__proto__` key is still visible. Coverage uses
 * `Object.hasOwn` and does not walk with `labels[key]` or `for...in`.
 */
export function pointLabelIssues(raw: unknown, min: number, max: number, step: number): string[] {
  const bound = scaleBoundsIssue(min, max, step)
  if (bound != null) return [bound]
  const points = scalePointValues(min, max, step)
  if (points == null) return ['scale point count must be from 2 to 11']
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    return ['point labels must cover every point']
  }
  const allowed = new Set(points.map((point) => String(point)))
  const issues: string[] = []
  for (const key of Object.keys(raw)) {
    if (!Object.hasOwn(raw, key) || !allowed.has(key)) {
      issues.push('point label key is not a scale point')
    }
  }
  for (const point of points) {
    const key = String(point)
    if (!Object.hasOwn(raw, key)) {
      issues.push('point label is missing')
      continue
    }
    const value = Object.getOwnPropertyDescriptor(raw, key)?.value
    if (typeof value !== 'string' || value.length === 0 || value.length > 200) {
      issues.push('point label must be text')
    }
  }
  return issues
}
