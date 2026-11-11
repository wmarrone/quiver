import { emptyAdjustmentBuckets } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  allocateNoLineConcession,
  feeAllocations,
  foldPassingFeeTotals,
  type FeeLineFact,
} from '../priceConcessions'

describe('allocateNoLineConcession', () => {
  it('splits by pre-tax and gives the remainder to the largest line', () => {
    const parts = allocateNoLineConcession(
      [
        { id: 'a', preTaxCents: 100 },
        { id: 'b', preTaxCents: 200 },
      ],
      10,
    )
    expect(parts.get('a')).toBe(3)
    expect(parts.get('b')).toBe(7)
  })

  it('breaks a pre-tax tie toward the lowest line id', () => {
    const parts = allocateNoLineConcession(
      [
        { id: 'b', preTaxCents: 50 },
        { id: 'a', preTaxCents: 50 },
      ],
      1,
    )
    expect(parts.get('a')).toBe(1)
    expect(parts.get('b')).toBe(0)
  })

  it('drops the concession when the invoice has no active lines or no pre-tax', () => {
    expect(allocateNoLineConcession([], 25).size).toBe(0)
    expect(allocateNoLineConcession([{ id: 'a', preTaxCents: 0 }], 25).size).toBe(0)
  })

  it('keeps a negative stored sign', () => {
    const parts = allocateNoLineConcession([{ id: 'a', preTaxCents: 100 }], -40)
    expect(parts.get('a')).toBe(-40)
  })
})

const mayWindow = {
  startDateInclusive: '2026-05-01',
  endDateExclusive: '2026-06-01',
  salesThroughDateExclusive: '2026-06-02',
}

describe('foldPassingFeeTotals', () => {
  it('splits a no-line concession onto the fee line and keeps the fitting count', () => {
    const lines: FeeLineFact[] = [
      {
        lineId: 'fee',
        invoiceId: 'inv',
        locationId: 1,
        role: 'tpa_fitting_fee',
        preTaxCents: 10_000,
        deliveredOn: '2026-05-10',
      },
      {
        lineId: 'aid',
        invoiceId: 'inv',
        locationId: 1,
        role: 'other',
        preTaxCents: 30_000,
        deliveredOn: '2026-05-10',
      },
    ]
    const allocations = feeAllocations(
      [{ invoiceId: 'inv', lineId: null, postedOn: '2026-05-12', cents: -4_000, bucket: 'other' }],
      lines.map((line) => ({
        id: line.lineId,
        invoiceId: line.invoiceId,
        preTaxCents: line.preTaxCents,
      })),
    )
    const folded = foldPassingFeeTotals(lines, allocations, mayWindow)
    expect(folded.get(1)).toEqual({
      fitCents: 9_000,
      fitCount: 1,
      addlCents: 0,
      fitBuckets: { ...emptyAdjustmentBuckets(), other: -1_000 },
      addlBuckets: emptyAdjustmentBuckets(),
    })
  })

  it('adds a concession posted after the delivery month without counting that delivery again', () => {
    const lines: FeeLineFact[] = [
      {
        lineId: 'fee',
        invoiceId: 'inv',
        locationId: 1,
        role: 'tpa_fitting_fee',
        preTaxCents: 10_000,
        deliveredOn: '2026-03-15',
      },
    ]
    const allocations = feeAllocations(
      [{ invoiceId: 'inv', lineId: 'fee', postedOn: '2026-05-20', cents: -1_500, bucket: 'other' }],
      [{ id: 'fee', invoiceId: 'inv', preTaxCents: 10_000 }],
    )
    const folded = foldPassingFeeTotals(lines, allocations, mayWindow)
    expect(folded.get(1)).toEqual({
      fitCents: -1_500,
      fitCount: 0,
      addlCents: 0,
      fitBuckets: { ...emptyAdjustmentBuckets(), other: -1_500 },
      addlBuckets: emptyAdjustmentBuckets(),
    })
  })

  it('adds an in-window concession on a fee delivered after the window without counting it', () => {
    const lines: FeeLineFact[] = [
      {
        lineId: 'fee',
        invoiceId: 'inv',
        locationId: 1,
        role: 'tpa_fitting_fee',
        preTaxCents: 10_000,
        deliveredOn: '2026-06-15',
      },
    ]
    const allocations = feeAllocations(
      [{ invoiceId: 'inv', lineId: null, postedOn: '2026-05-12', cents: -1_500, bucket: 'other' }],
      [{ id: 'fee', invoiceId: 'inv', preTaxCents: 10_000 }],
    )
    const folded = foldPassingFeeTotals(lines, allocations, mayWindow)
    expect(folded.get(1)).toEqual({
      fitCents: -1_500,
      fitCount: 0,
      addlCents: 0,
      fitBuckets: { ...emptyAdjustmentBuckets(), other: -1_500 },
      addlBuckets: emptyAdjustmentBuckets(),
    })
  })
})
