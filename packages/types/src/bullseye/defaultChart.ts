import { z } from 'zod'

/** Inclusive upper bound for a stored or appended breakpoint, in dB. */
export const BULLSEYE_BREAKPOINT_MAX = 200

/** Inclusive ring count accepted by the chart schema and the shared control. */
export const BULLSEYE_RING_MIN = 1
export const BULLSEYE_RING_MAX = 10

/**
 * Catalog fallback. Deeply readonly so callers cannot mutate the shared chart.
 * `resolveBullseyeConfig` spreads a copy before returning it.
 */
export const BULLSEYE_FALLBACK_CHART = {
  rings: 3,
  breakpoints: [5, 10, 15],
} as const

export type BullseyeDefaultChart = {
  rings: number
  breakpoints: readonly number[]
}

export const bullseyeDefaultChartSchema = z
  .object({
    rings: z.number().int().min(BULLSEYE_RING_MIN).max(BULLSEYE_RING_MAX),
    breakpoints: z.array(z.number().gt(0).lte(BULLSEYE_BREAKPOINT_MAX)),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.breakpoints.length !== value.rings) {
      ctx.addIssue({
        code: 'custom',
        message: 'Breakpoint count must equal the ring count',
        path: ['breakpoints'],
      })
    }
    for (let i = 1; i < value.breakpoints.length; i++) {
      const current = value.breakpoints[i]!
      const previous = value.breakpoints[i - 1]!
      if (!(current > previous)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Breakpoints must be strictly increasing',
          path: ['breakpoints', i],
        })
      }
    }
  })

function seedStep(seed: BullseyeDefaultChart): number {
  const points = seed.breakpoints
  if (points.length >= 2) {
    const gap = points[points.length - 1]! - points[points.length - 2]!
    if (Number.isFinite(gap) && gap > 0) return gap
  }
  if (points.length >= 1) {
    const only = points[points.length - 1]!
    if (Number.isFinite(only) && only > 0) return only
  }
  return BULLSEYE_BREAKPOINT_MAX
}

function stepFor(working: readonly number[], seed: BullseyeDefaultChart): number {
  const last = working[working.length - 1]!
  if (working.length >= 2) {
    const gap = last - working[working.length - 2]!
    if (Number.isFinite(gap) && gap > 0) return gap
  }
  if (working.length === 1 && Number.isFinite(last) && last > 0) return last
  return seedStep(seed)
}

function appendOne(working: number[], seed: BullseyeDefaultChart): void {
  if (working.length === 0) {
    working.push(BULLSEYE_BREAKPOINT_MAX)
    return
  }
  const last = working[working.length - 1]!
  const candidate = last + stepFor(working, seed)
  if (Number.isFinite(candidate) && candidate > last && candidate <= BULLSEYE_BREAKPOINT_MAX) {
    working.push(candidate)
    return
  }
  // The step would pass the cap, or the last value is already at or above it.
  working.push(BULLSEYE_BREAKPOINT_MAX)
}

/** `GET /api/bullseye/defaults`. Extra fields fail the client parse. */
export const bullseyeDefaultsResponseSchema = z
  .object({
    chart: bullseyeDefaultChartSchema,
  })
  .strict()

/**
 * Resize a breakpoint list to `rings`. Carried values are never rewritten.
 * Appended values are finite and at or below `BULLSEYE_BREAKPOINT_MAX`.
 * `seed` is required and must be a schema-valid chart.
 */
export function resizeBreakpoints(
  list: readonly number[],
  rings: number,
  seed: BullseyeDefaultChart,
): number[] {
  // 0 stays legal here: a negative or non-finite count returns an empty list.
  // Callers that accept input clamp to BULLSEYE_RING_MIN before they call this.
  const target = Number.isFinite(rings)
    ? Math.min(BULLSEYE_RING_MAX, Math.max(0, Math.trunc(rings)))
    : 0
  const source = list.length === 0 ? [...seed.breakpoints] : [...list]
  if (source.length >= target) return source.slice(0, target)
  const working = source
  while (working.length < target) {
    appendOne(working, seed)
  }
  return working
}
