import { describe, expect, it } from 'vitest'
import type { PresentableScreen } from '../contract'
import { stepScreen, suggestedOrder } from '../order'

function screen(key: string, sortOrder: number, appliesTo: string[] = []): PresentableScreen {
  return { key, sortOrder, appliesTo } as unknown as PresentableScreen
}

const all = [
  screen('a', 10, ['eval']),
  screen('b', 20, ['eval', 'fit']),
  screen('c', 30, ['fit']),
  screen('d', 40, ['eval']),
  screen('e', 50),
]

describe('suggested order (C10)', () => {
  it('lists only screens that apply to the visit type, plus screens that apply to all', () => {
    expect(suggestedOrder(all, 'eval').map((s) => s.key)).toEqual(['a', 'b', 'd', 'e'])
    expect(suggestedOrder(all, 'fit').map((s) => s.key)).toEqual(['b', 'c', 'e'])
    expect(suggestedOrder(all, null).map((s) => s.key)).toEqual(['e'])
  })
})

describe('Next and Previous (AC-26)', () => {
  const step = (live: string | null, dir: 'next' | 'previous', type: string | null = 'eval') =>
    stepScreen(all, type, live, dir)?.key ?? null

  it('moves along the suggested order', () => {
    expect(step('a', 'next')).toBe('b')
    expect(step('b', 'next')).toBe('d')
    expect(step('d', 'previous')).toBe('b')
  })

  it('is unavailable at either end instead of wrapping around', () => {
    expect(step('e', 'next')).toBeNull()
    expect(step('a', 'previous')).toBeNull()
  })

  it('starts at the first suggested screen when nothing is live', () => {
    expect(step(null, 'next')).toBe('a')
    expect(step(null, 'previous')).toBeNull()
  })

  it('from a screen outside the suggested order, moves to the nearest suggested neighbour (Flo-10)', () => {
    // `c` is not in the evaluation order; it sits between `b` and `d`.
    expect(step('c', 'next')).toBe('d')
    expect(step('c', 'previous')).toBe('b')
  })

  it('is unavailable from an off-order screen when no suggested screen lies that way', () => {
    // For `fit`, `a` and `d` are off-order; nothing suggested precedes `a`.
    expect(step('a', 'previous', 'fit')).toBeNull()
    expect(step('a', 'next', 'fit')).toBe('b')
  })
})
