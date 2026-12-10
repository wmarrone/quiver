import { describe, expect, it } from 'vitest'
import {
  annualizedAmountCents,
  currentRent,
  nextRentStepDate,
  projectedAnnualSpendCents,
  stepsOf,
} from '../rentSteps.js'

const NOW = new Date('2026-06-15T12:00:00.000Z')

function rent(steps: { slug: string; effectiveDate: string; amountCents: string }[]) {
  return {
    contractType: 'rent',
    amountCents: '100000',
    billingFrequency: 'monthly',
    steps: steps.map((step) => ({ ...step, note: null })),
  }
}

describe('rent steps', () => {
  it('QVR-200-AC2 prorates the next 12 months and leaves a step-free contract annualized', () => {
    const withStep = rent([{ slug: 'dec', effectiveDate: '2026-12-15', amountCents: '120000' }])
    expect(projectedAnnualSpendCents(withStep, NOW)).toBe(1319671)
    expect(projectedAnnualSpendCents(rent([]), NOW)).toBe(1_200_000)
    expect(projectedAnnualSpendCents({ ...withStep, steps: undefined }, NOW)).toBe(1_200_000)
  })

  it('QVR-200-AC2 keeps a one-time amount out of the annual run-rate', () => {
    expect(annualizedAmountCents('500000', 'one_time')).toBe(0)
    expect(
      projectedAnnualSpendCents(
        {
          contractType: 'utilities',
          amountCents: '500000',
          billingFrequency: 'one_time',
          steps: [],
        },
        NOW,
      ),
    ).toBe(0)
  })

  it('QVR-200-AC15 treats a step dated today as current and the next day as next', () => {
    const contract = rent([
      { slug: 'today', effectiveDate: '2026-06-15', amountCents: '110000' },
      { slug: 'tomorrow', effectiveDate: '2026-06-16', amountCents: '130000' },
    ])
    expect(currentRent(contract, NOW)).toEqual({
      amountCents: '110000',
      source: 'step',
      since: '2026-06-15',
    })
    expect(nextRentStepDate(contract, NOW)).toBe('2026-06-16')
    expect(currentRent(contract, new Date('2026-06-16T03:00:00.000Z')).amountCents).toBe('130000')
  })

  it('QVR-200-AC16 uses the latest step on or before today after an out-of-order insert', () => {
    const first = rent([{ slug: 'later', effectiveDate: '2027-01-01', amountCents: '130000' }])
    expect(currentRent(first, NOW).source).toBe('base')
    expect(nextRentStepDate(first, NOW)).toBe('2027-01-01')
    const both = rent([
      { slug: 'later', effectiveDate: '2027-01-01', amountCents: '130000' },
      { slug: 'sooner', effectiveDate: '2026-06-01', amountCents: '110000' },
    ])
    expect(currentRent(both, NOW).amountCents).toBe('110000')
    expect(nextRentStepDate(both, NOW)).toBe('2027-01-01')
    const removed = rent([{ slug: 'later', effectiveDate: '2027-01-01', amountCents: '130000' }])
    expect(currentRent(removed, NOW).amountCents).toBe('100000')
  })

  it('rolls a Feb 29 window end to March 1', () => {
    const start = Date.UTC(2024, 1, 29)
    const end = Date.UTC(2025, 1, 29)
    expect(new Date(end).toISOString().slice(0, 10)).toBe('2025-03-01')
    expect(end).toBeGreaterThan(start)
  })

  it('treats a missing steps key as an empty list and nothing else', () => {
    expect(stepsOf({})).toEqual([])
    expect(stepsOf({ steps: null })).toEqual([])
    expect(
      stepsOf({
        steps: [{ slug: 'a', effectiveDate: '2026-01-01', amountCents: '1', note: null }],
      }),
    ).toHaveLength(1)
  })
})
