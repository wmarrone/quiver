import { describe, expect, it, vi } from 'vitest'
import { DEFINITION_VERSION } from '@quiver/definitions'
import {
  CohortReceiptRequiredError,
  consumeCohortReceipt,
  consumeLatestCohortReceipt,
  insertCohortReceipt,
} from '../cohortRecomputeReceipt'

describe('cohort recompute receipts', () => {
  it('inserts a cli receipt at the deployed version', async () => {
    const query = vi.fn().mockResolvedValue({ affectedRows: 1 })
    const receipt = await insertCohortReceipt(
      { query },
      {
        channel: 'cli',
        orgId: 4,
        trailingMonths: 13,
        requestedByUserId: null,
        actingAsUserId: null,
        now: new Date('2026-10-26T12:00:00.000Z'),
      },
    )
    expect(receipt.slug).toHaveLength(24)
    expect(query.mock.calls[0]?.[1]?.[4]).toBe(DEFINITION_VERSION)
    expect(query.mock.calls[0]?.[1]?.[1]).toBe('cli')
  })

  it('refuses a second use and a missing row', async () => {
    const query = vi.fn().mockResolvedValue({ affectedRows: 0 })
    await expect(
      consumeCohortReceipt(
        { query },
        {
          slug: 'a'.repeat(24),
          channel: 'operator',
          orgId: 4,
          trailingMonths: 13,
          requestedByUserId: 8,
        },
      ),
    ).rejects.toBeInstanceOf(CohortReceiptRequiredError)
  })

  it('uses the newest unused receipt and then refuses when none remain', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ slug: 'b'.repeat(24) }])
      .mockResolvedValueOnce({ affectedRows: 1 })
    const slug = await consumeLatestCohortReceipt(
      { query },
      { channel: 'cli', orgId: 4, trailingMonths: 13, requestedByUserId: null },
    )
    expect(slug).toBe('b'.repeat(24))
    expect(query.mock.calls[0]?.[0]).toContain('requested_by_user_id <=> ?')

    query.mockResolvedValueOnce([])
    await expect(
      consumeLatestCohortReceipt(
        { query },
        { channel: 'cli', orgId: 4, trailingMonths: 13, requestedByUserId: null },
      ),
    ).rejects.toBeInstanceOf(CohortReceiptRequiredError)
  })
})
