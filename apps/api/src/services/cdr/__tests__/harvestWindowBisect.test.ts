import { describe, expect, it, vi } from 'vitest'
import { SunoServerError } from '../../../cdr/adapters/suno/SunoClient'
import {
  ONE_DAY_MS,
  runWindowsWith503Bisect,
  splitHarvestWindowOn503,
} from '../harvestWindowBisect'

describe('splitHarvestWindowOn503', () => {
  it('splits a 365-day sale-item window into two strictly smaller halves', () => {
    const from = new Date('2025-01-01T00:00:00.000Z')
    const to = new Date('2026-01-01T00:00:00.000Z')
    const parent = to.getTime() - from.getTime()
    expect(parent).toBe(365 * ONE_DAY_MS)
    const split = splitHarvestWindowOn503(from, to, 'sale_item')
    expect(split).not.toBeNull()
    if (split == null) return
    const leftSpan = split.left.to.getTime() - split.left.from.getTime()
    const rightSpan = split.right.to.getTime() - split.right.from.getTime()
    expect(leftSpan).toBeGreaterThan(0)
    expect(rightSpan).toBeGreaterThan(0)
    expect(leftSpan).toBeLessThan(parent)
    expect(rightSpan).toBeLessThan(parent)
    expect(leftSpan).toBeLessThanOrEqual(366 * ONE_DAY_MS)
    expect(rightSpan).toBeLessThanOrEqual(366 * ONE_DAY_MS)
    expect(split.left.to.getTime()).toBe(split.right.from.getTime())
  })

  it('splits a ~1.5 day appointment window into shrinking halves', () => {
    const from = new Date('2026-01-01T00:00:00.000Z')
    const to = new Date('2026-01-02T12:00:00.000Z')
    const parent = to.getTime() - from.getTime()
    const split = splitHarvestWindowOn503(from, to, 'appointment')
    expect(split).not.toBeNull()
    if (split == null) return
    expect(split.left.to.getTime() - split.left.from.getTime()).toBeLessThan(parent)
    expect(split.right.to.getTime() - split.right.from.getTime()).toBeLessThan(parent)
    expect(split.left.to.getTime()).toBe(split.right.from.getTime())
  })

  it('fails when a sale-item split would not shrink', () => {
    const from = new Date('2026-01-01T00:00:00.000Z')
    const to = new Date('2026-01-02T00:00:01.000Z')
    expect(splitHarvestWindowOn503(from, to, 'sale_item')).toBeNull()
  })

  it('fails a span of one day or less without splitting', () => {
    const from = new Date('2026-01-01T00:00:00.000Z')
    const to = new Date('2026-01-02T00:00:00.000Z')
    expect(splitHarvestWindowOn503(from, to, 'appointment')).toBeNull()
    expect(splitHarvestWindowOn503(from, to, 'sale_item')).toBeNull()
  })
})

describe('runWindowsWith503Bisect', () => {
  it('replaces a 365-day 503 with two narrower windows and does not retry the parent', async () => {
    const from = new Date('2025-01-01T00:00:00.000Z')
    const to = new Date('2026-01-01T00:00:00.000Z')
    const seen: Array<{ from: string; to: string }> = []
    const result = await runWindowsWith503Bisect({
      windows: [{ from, to }],
      kind: 'sale_item',
      bounds: (w) => w,
      cloneWithBounds: (_parent, nextFrom, nextTo) => ({ from: nextFrom, to: nextTo }),
      runWindow: async (w) => {
        seen.push({ from: w.from.toISOString(), to: w.to.toISOString() })
        if (w.from.getTime() === from.getTime() && w.to.getTime() === to.getTime()) {
          throw new SunoServerError('Suno returned 503', 503)
        }
      },
    })
    expect(result.error).toBeUndefined()
    expect(seen).toHaveLength(3)
    expect(seen[0]).toEqual({
      from: from.toISOString(),
      to: to.toISOString(),
    })
    expect(seen.filter((w) => w.from === from.toISOString() && w.to === to.toISOString())).toHaveLength(
      1,
    )
    const halves = seen.slice(1)
    expect(halves).toHaveLength(2)
    for (const half of halves) {
      expect(new Date(half.to).getTime() - new Date(half.from).getTime()).toBeLessThan(
        to.getTime() - from.getTime(),
      )
    }
  })

  it('fails a 503 that cannot shrink without looping', async () => {
    const from = new Date('2026-01-01T00:00:00.000Z')
    const to = new Date('2026-01-02T00:00:01.000Z')
    const runWindow = vi.fn(async () => {
      throw new SunoServerError('Suno returned 503', 503)
    })
    const result = await runWindowsWith503Bisect({
      windows: [{ from, to }],
      kind: 'sale_item',
      bounds: (w) => w,
      cloneWithBounds: (_parent, nextFrom, nextTo) => ({ from: nextFrom, to: nextTo }),
      runWindow,
    })
    expect(result.error).toBeInstanceOf(SunoServerError)
    expect(runWindow).toHaveBeenCalledTimes(1)
  })
})
