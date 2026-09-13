import { SunoServerError } from '../../cdr/adapters/suno/SunoClient'

export const ONE_DAY_MS = 24 * 60 * 60 * 1000
export const SALE_ITEM_HALF_MAX_DAYS = 366

export type BisectKind = 'appointment' | 'sale_item'

export type DateWindow = { from: Date; to: Date }

export function isSuno503(error: unknown): boolean {
  return error instanceof SunoServerError && error.status === 503
}

export function windowSpanMs(from: Date, to: Date): number {
  return to.getTime() - from.getTime()
}

function utcDateOnly(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

/**
 * Split `[from, to]` at the midpoint. Overlap the midpoint by one instant
 * (appointments) or one UTC service date (sale-items) only when both halves
 * stay strictly smaller than the parent. Sale-item halves must be ≤ 366 days.
 * Returns null when the window cannot shrink (caller fails that window).
 */
export function splitHarvestWindowOn503(
  from: Date,
  to: Date,
  kind: BisectKind,
): { left: DateWindow; right: DateWindow } | null {
  const parentSpan = windowSpanMs(from, to)
  if (parentSpan <= ONE_DAY_MS) return null

  const mid = new Date(from.getTime() + Math.floor(parentSpan / 2))
  let leftTo: Date
  let rightFrom: Date

  if (kind === 'appointment') {
    leftTo = mid
    rightFrom = mid
  } else {
    const midDay = utcDateOnly(mid)
    leftTo = midDay
    rightFrom = midDay
  }

  const leftSpan = windowSpanMs(from, leftTo)
  const rightSpan = windowSpanMs(rightFrom, to)
  if (leftSpan <= 0 || rightSpan <= 0) return null
  if (leftSpan >= parentSpan || rightSpan >= parentSpan) return null

  if (kind === 'sale_item') {
    const maxHalf = SALE_ITEM_HALF_MAX_DAYS * ONE_DAY_MS
    if (leftSpan > maxHalf || rightSpan > maxHalf) return null
  }

  return {
    left: { from: new Date(from.getTime()), to: leftTo },
    right: { from: rightFrom, to: new Date(to.getTime()) },
  }
}

export async function runWindowsWith503Bisect<T>(opts: {
  windows: T[]
  kind: BisectKind
  bounds: (window: T) => DateWindow
  cloneWithBounds: (parent: T, from: Date, to: Date) => T
  runWindow: (window: T) => Promise<void>
}): Promise<{ error?: unknown; failedWindow?: T }> {
  const queue = [...opts.windows]
  while (queue.length > 0) {
    const window = queue.shift()!
    try {
      await opts.runWindow(window)
    } catch (error) {
      if (!isSuno503(error)) return { error, failedWindow: window }
      const { from, to } = opts.bounds(window)
      const split = splitHarvestWindowOn503(from, to, opts.kind)
      if (split == null) return { error, failedWindow: window }
      queue.unshift(
        opts.cloneWithBounds(window, split.left.from, split.left.to),
        opts.cloneWithBounds(window, split.right.from, split.right.to),
      )
    }
  }
  return {}
}
