import { describe, expect, it, vi } from 'vitest'
import { Readable } from 'node:stream'
import type { CdrLineItem } from '../../../../entities/CdrLineItem'
import type { CdrPayment } from '../../../../entities/CdrPayment'
import {
  BILLING_REMAP_CURSOR_FILE_DONE,
  BillingRemapCatalogGoneError,
  findPaymentForUiReportUpdate,
  pickTightResidual,
  paymentJoinMatches,
  remapBillingIdsForOrg,
  rewriteOrMergeLine,
  rewriteOrMergePayment,
} from '../remapBillingIds'
import { isChicagoVcpHour } from '../chicagoVcpHour'
import {
  billingInboundCents,
  billingInboundCentsSql,
  billingRefundOutflowCents,
  billingRefundOutflowCentsSql,
  billingTransactionSignedCents,
} from '../../billingTransactionSignedCents'
import type { SunoSplitGetStore } from '../../sunoSplit/sunoSplitPorts'

describe('tight residual and payment join', () => {
  it('does not guess when two unmatched synthetics remain', () => {
    expect(
      pickTightResidual([
        { ehrId: '9001:a' },
        { ehrId: '9001:b' },
      ]),
    ).toBeNull()
    expect(pickTightResidual([{ ehrId: '9001:a' }])?.ehrId).toBe('9001:a')
    expect(pickTightResidual([])).toBeNull()
  })

  it('joins payments by namespaced id, charge_id, or un-namespaced ehr_id', () => {
    expect(
      paymentJoinMatches({
        row: { ehrId: 'payment:88', chargeId: null, transactionType: 'payment' },
        feedId: '88',
        kind: 'payment',
      }),
    ).toBe(true)
    expect(
      paymentJoinMatches({
        row: { ehrId: 'syn', chargeId: '88', transactionType: 'payment' },
        feedId: '88',
        kind: 'payment',
      }),
    ).toBe(true)
    expect(
      paymentJoinMatches({
        row: { ehrId: '88', chargeId: null, transactionType: 'payment' },
        feedId: '88',
        kind: 'payment',
      }),
    ).toBe(true)
    expect(
      paymentJoinMatches({
        row: { ehrId: 'payment:88', chargeId: null, transactionType: 'refund' },
        feedId: '88',
        kind: 'refund',
      }),
    ).toBe(false)
  })

  it('finds a remapped payment by namespaced ehr_id when legacy is the invoice occurrence', async () => {
    const remapped = {
      id: 'pay1',
      ehrId: 'payment:88',
      legacyEhrId: '9001:1',
      chargeId: null,
    }
    const findOne = vi.fn(async ({ where }: { where: { ehrId?: string; legacyEhrId?: string } }) => {
      if (where.ehrId === 'payment:88') return remapped
      return null
    })
    const found = await findPaymentForUiReportUpdate(
      { findOne },
      {
        orgId: 1,
        ehrSystem: 1,
        syntheticEhrId: '88',
        chargeId: '88',
        kind: 'payment',
      },
    )
    expect(found?.ehrId).toBe('payment:88')
    expect(findOne).toHaveBeenCalled()
  })
})

describe('billingTransactionSignedCents', () => {
  it('stores payment and credit_payment as-is and flips refunds', () => {
    expect(billingTransactionSignedCents('payment', -50)).toBe(-50)
    expect(billingTransactionSignedCents('credit_payment', 25)).toBe(25)
    expect(billingTransactionSignedCents('refund', 40)).toBe(-40)
    expect(billingTransactionSignedCents('refund', -40)).toBe(-40)
    expect(() => billingTransactionSignedCents('unknown', 1)).toThrow(/unknown type/)
  })

  it('inbound CASE keeps payments and zeros refunds and unknown types', () => {
    expect(billingInboundCents('payment', 50)).toBe(50)
    expect(billingInboundCents('credit_payment', 25)).toBe(25)
    expect(billingInboundCents('refund', 40)).toBe(0)
    expect(billingInboundCents('unknown', 1)).toBe(0)
    expect(billingInboundCentsSql('payment')).toContain("IN ('payment', 'credit_payment')")
    expect(billingInboundCentsSql('payment')).toMatch(/ELSE 0/)
    expect(billingInboundCentsSql('payment')).not.toContain('refund')
  })

  it('refund outflow ABS matches signed refund magnitude and zeros inbound', () => {
    expect(billingRefundOutflowCents('refund', 40)).toBe(40)
    expect(billingRefundOutflowCents('refund', -40)).toBe(40)
    expect(billingRefundOutflowCents('refund', 40)).toBe(
      Math.abs(billingTransactionSignedCents('refund', 40)),
    )
    expect(billingRefundOutflowCents('payment', 50)).toBe(0)
    expect(billingRefundOutflowCents('unknown', 1)).toBe(0)
    expect(billingRefundOutflowCentsSql('payment')).toContain("= 'refund'")
    expect(billingRefundOutflowCentsSql('payment')).toContain('ABS(')
    expect(billingRefundOutflowCentsSql('payment')).toMatch(/ELSE 0/)
  })
})

describe('isChicagoVcpHour', () => {
  it('is true only at 2am America/Chicago', () => {
    expect(isChicagoVcpHour(new Date('2026-09-09T07:00:00.000Z'))).toBe(true)
    expect(isChicagoVcpHour(new Date('2026-09-09T08:00:00.000Z'))).toBe(false)
  })
})

describe('rewrite vs merge-then-deactivate', () => {
  it('rewrites when the target ehr_id is free', async () => {
    const source = { id: '1', orgId: 1, ehrSystem: 1, ehrId: '9001:syn', legacyEhrId: null }
    const save = vi.fn(async (row: object) => row)
    const manager = {
      getRepository: () => ({
        findOne: vi.fn(async () => null),
        save,
      }),
    }
    const outcome = await rewriteOrMergeLine(manager as never, {
      source: source as CdrLineItem,
      targetEhrId: '555',
    })
    expect(outcome).toBe('rewritten')
    expect(source.ehrId).toBe('555')
    expect(source.legacyEhrId).toBe('9001:syn')
  })

  it('merges then deactivates on a unique collision', async () => {
    const source = {
      id: '1',
      orgId: 1,
      ehrSystem: 1,
      ehrId: '9001:syn',
      legacyEhrId: null as string | null,
      deactivatedAt: null as Date | null,
    }
    const occupant = {
      id: '2',
      orgId: 1,
      ehrSystem: 1,
      ehrId: '555',
      legacyEhrId: null as string | null,
      deactivatedAt: null as Date | null,
    }
    const save = vi.fn(async (row: object) => row)
    const manager = {
      getRepository: () => ({
        findOne: vi.fn(async () => occupant),
        save,
      }),
    }
    const outcome = await rewriteOrMergePayment(manager as never, {
      source: source as CdrPayment,
      targetEhrId: 'payment:88',
    })
    expect(outcome).toBe('merged')
    expect(occupant.legacyEhrId).toBe('9001:syn')
    expect(source.deactivatedAt).toBeInstanceOf(Date)
    expect(source.ehrId).toBe('9001:syn')
  })

  it('revives a deactivated occupant instead of leaving no active row', async () => {
    const source = {
      id: '1',
      orgId: 1,
      ehrSystem: 1,
      ehrId: '9001:syn',
      legacyEhrId: null as string | null,
      deactivatedAt: null as Date | null,
    }
    const occupant = {
      id: '2',
      orgId: 1,
      ehrSystem: 1,
      ehrId: '555',
      legacyEhrId: null as string | null,
      deactivatedAt: new Date('2026-01-01T00:00:00.000Z') as Date | null,
    }
    const save = vi.fn(async (row: object) => row)
    const outcome = await rewriteOrMergeLine(
      {
        getRepository: () => ({
          findOne: vi.fn(async () => occupant),
          save,
        }),
      } as never,
      { source: source as CdrLineItem, targetEhrId: '555' },
    )
    expect(outcome).toBe('merged')
    expect(occupant.deactivatedAt).toBeNull()
    expect(occupant.legacyEhrId).toBe('9001:syn')
    expect(source.deactivatedAt).toBeInstanceOf(Date)
  })

  it('is a no-op when the row is already feed-shaped', async () => {
    const source = { id: '1', orgId: 1, ehrSystem: 1, ehrId: '555', legacyEhrId: '9001:syn' }
    const outcome = await rewriteOrMergeLine(
      { getRepository: () => ({ findOne: vi.fn(), save: vi.fn() }) } as never,
      { source: source as CdrLineItem, targetEhrId: '555' },
    )
    expect(outcome).toBe('noop')
  })
})

function catalogFileQb(getMany: () => Promise<unknown[]>) {
  return {
    createQueryBuilder: () => ({
      innerJoinAndSelect: () => ({
        where: () => ({
          andWhere: () => ({
            andWhere: () => ({
              andWhere: () => ({
                orderBy: () => ({ getMany }),
              }),
            }),
          }),
        }),
      }),
    }),
  }
}

const LINE_ITEM_CATALOG_FILE = {
  id: 1,
  kind: 'line_item',
  sunoPracticeId: '1663',
  splitS3Key: 'cdr/suno/split/1663/line_item/a.csv',
  drop: {
    sourceKey: 'partners/suno/inbound/line item_report_09_04_2026_04_00_00.csv',
    sourceVersionId: 'v1',
  },
}

describe('remapBillingIdsForOrg stamp rules', () => {
  it('does not stamp when facts exist and the catalog file list is empty', async () => {
    const update = vi.fn()
    const ds = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrInvoice' || entity.name === 'CdrLineItem' || entity.name === 'CdrPayment') {
          return { count: async () => 1 }
        }
        if (entity.name === 'OrgEhrConnection') {
          return { update, findOne: async () => ({ billingRemapCursorFileId: null, billingRemapCursorRow: null }) }
        }
        if (entity.name === 'CdrInboundFile') return catalogFileQb(async () => [])
        return {}
      },
      createQueryRunner: () => {
        throw new Error('empty catalog must not start a remap transaction')
      },
    }
    const result = await remapBillingIdsForOrg({
      dataSource: ds as never,
      orgId: 1,
      ehrSystem: 1,
      sunoPracticeId: '1663',
      connectionId: 9,
      billingIdsRemappedAt: null,
      splitGet: {
        getObjectStreamByKey: async () => {
          throw new Error('empty catalog must not Get')
        },
      },
      deadlineMs: Date.now() + 60_000,
      now: () => new Date('2026-09-09T18:00:00.000Z'),
      onHeartbeat: async () => {},
    })
    expect(result.status).toBe('waiting-catalog')
    expect(update).not.toHaveBeenCalled()
  })

  it('skips a catalog file already marked complete on the remap cursor', async () => {
    const getObjectStreamByKey = vi.fn(async () => {
      throw new Error('must not reopen a completed catalog file')
    })
    const update = vi.fn()
    const ds = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrInvoice' || entity.name === 'CdrLineItem' || entity.name === 'CdrPayment') {
          return { count: async () => 1 }
        }
        if (entity.name === 'OrgEhrConnection') {
          return {
            update,
            findOne: async () => ({
              billingRemapCursorFileId: 1,
              billingRemapCursorRow: BILLING_REMAP_CURSOR_FILE_DONE,
            }),
          }
        }
        if (entity.name === 'CdrInboundFile') {
          return catalogFileQb(async () => [LINE_ITEM_CATALOG_FILE])
        }
        return {}
      },
      createQueryRunner: () => ({
        connect: async () => {},
        startTransaction: async () => {},
        commitTransaction: async () => {},
        rollbackTransaction: async () => {},
        release: async () => {},
        isTransactionActive: true,
        manager: {},
      }),
    }
    const result = await remapBillingIdsForOrg({
      dataSource: ds as never,
      orgId: 1,
      ehrSystem: 1,
      sunoPracticeId: '1663',
      connectionId: 9,
      billingIdsRemappedAt: null,
      splitGet: { getObjectStreamByKey },
      deadlineMs: Date.now() + 60_000,
      now: () => new Date('2026-09-09T18:00:00.000Z'),
      onHeartbeat: async () => {},
    })
    expect(result.status).toBe('finished')
    expect(getObjectStreamByKey).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({
        billingIdsRemappedAt: expect.any(Date),
        billingRemapCursorFileId: null,
        billingRemapCursorRow: null,
      }),
    )
  })

  it('does not stamp when split and archive both 404', async () => {
    const gone = Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' })
    const splitGet: SunoSplitGetStore = {
      getObjectStreamByKey: async () => {
        throw gone
      },
      getArchiveObjectStreamByKey: async () => {
        throw gone
      },
    }
    const update = vi.fn()
    const ds = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrInvoice' || entity.name === 'CdrLineItem' || entity.name === 'CdrPayment') {
          return { count: async () => 1 }
        }
        if (entity.name === 'OrgEhrConnection') {
          return {
            update,
            findOne: async () => ({ billingRemapCursorFileId: null, billingRemapCursorRow: null }),
          }
        }
        if (entity.name === 'CdrInboundFile') {
          return catalogFileQb(async () => [LINE_ITEM_CATALOG_FILE])
        }
        return {}
      },
      createQueryRunner: () => ({
        connect: async () => {},
        startTransaction: async () => {},
        commitTransaction: async () => {},
        rollbackTransaction: async () => {},
        release: async () => {},
        isTransactionActive: false,
        manager: {},
      }),
    }
    await expect(
      remapBillingIdsForOrg({
        dataSource: ds as never,
        orgId: 1,
        ehrSystem: 1,
        sunoPracticeId: '1663',
        connectionId: 9,
        billingIdsRemappedAt: null,
        splitGet,
        deadlineMs: Date.now() + 60_000,
        now: () => new Date('2026-09-09T18:00:00.000Z'),
        onHeartbeat: async () => {},
      }),
    ).rejects.toBeInstanceOf(BillingRemapCatalogGoneError)
    expect(update).not.toHaveBeenCalled()
  })

  it('does not stamp on a budget stop before the catalog walk finishes', async () => {
    const splitGet: SunoSplitGetStore = {
      getObjectStreamByKey: async () => ({
        body: Readable.from('sale_item_id,sale_id\n1,1\n'),
        contentLength: 20,
      }),
    }
    const update = vi.fn()
    const ds = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrInvoice' || entity.name === 'CdrLineItem' || entity.name === 'CdrPayment') {
          return { count: async () => 1 }
        }
        if (entity.name === 'OrgEhrConnection') {
          return {
            update,
            findOne: async () => ({ billingRemapCursorFileId: null, billingRemapCursorRow: null }),
          }
        }
        if (entity.name === 'CdrInboundFile') {
          return catalogFileQb(async () => [LINE_ITEM_CATALOG_FILE])
        }
        return {}
      },
      createQueryRunner: () => ({
        connect: async () => {},
        startTransaction: async () => {},
        commitTransaction: async () => {},
        rollbackTransaction: async () => {},
        release: async () => {},
        isTransactionActive: true,
        manager: {
          getRepository: () => ({
            findOne: async () => null,
            find: async () => [],
            save: async () => {},
          }),
        },
      }),
    }
    const result = await remapBillingIdsForOrg({
      dataSource: ds as never,
      orgId: 1,
      ehrSystem: 1,
      sunoPracticeId: '1663',
      connectionId: 9,
      billingIdsRemappedAt: null,
      splitGet,
      deadlineMs: Date.now() - 1,
      now: () => new Date('2026-09-09T18:00:00.000Z'),
      onHeartbeat: async () => {},
    })
    expect(result.status).toBe('budget-stop')
    expect(update).not.toHaveBeenCalled()
  })

  it('skips foreign practice_id on the split catalog, not only archive', async () => {
    const save = vi.fn()
    const getObjectStreamByKey = vi.fn(async (key: string, claimedPracticeId: string) => {
      expect(key).toBe('cdr/suno/split/1663/line_item/a.csv')
      expect(claimedPracticeId).toBe('1663')
      return {
        body: Readable.from('practice_id,sale_id,sale_item_id,item_amount\n4204,9,9,115.00\n'),
        contentLength: 60,
      }
    })
    const splitGet: SunoSplitGetStore = { getObjectStreamByKey }
    const update = vi.fn()
    const ds = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrInvoice' || entity.name === 'CdrLineItem' || entity.name === 'CdrPayment') {
          return { count: async () => 1 }
        }
        if (entity.name === 'OrgEhrConnection') {
          return {
            update,
            findOne: async () => ({ billingRemapCursorFileId: null, billingRemapCursorRow: null }),
          }
        }
        if (entity.name === 'CdrInboundFile') {
          return catalogFileQb(async () => [LINE_ITEM_CATALOG_FILE])
        }
        return {}
      },
      createQueryRunner: () => ({
        connect: async () => {},
        startTransaction: async () => {},
        commitTransaction: async () => {},
        rollbackTransaction: async () => {},
        release: async () => {},
        isTransactionActive: true,
        manager: {
          getRepository: () => ({
            findOne: async () => {
              throw new Error('foreign practice_id must not resolve lines')
            },
            find: async () => [],
            save,
          }),
        },
      }),
    }
    const result = await remapBillingIdsForOrg({
      dataSource: ds as never,
      orgId: 1,
      ehrSystem: 1,
      sunoPracticeId: '1663',
      connectionId: 9,
      billingIdsRemappedAt: null,
      splitGet,
      deadlineMs: Date.now() + 60_000,
      now: () => new Date('2026-09-09T18:00:00.000Z'),
      onHeartbeat: async () => {},
    })
    expect(result.status).toBe('finished')
    expect(save).not.toHaveBeenCalled()
    expect(getObjectStreamByKey).toHaveBeenCalledWith(
      'cdr/suno/split/1663/line_item/a.csv',
      '1663',
    )
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ billingIdsRemappedAt: expect.any(Date) }),
    )
  })

  it('skips foreign practice_id on the archive catalog as well as split', async () => {
    const save = vi.fn()
    const gone = Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' })
    const getObjectStreamByKey = vi.fn(async () => {
      throw gone
    })
    const getArchiveObjectStreamByKey = vi.fn(async (key: string) => {
      expect(key).toMatch(/^cdr\/suno\/archive\//)
      expect(key).not.toMatch(/partners\/suno\/inbound/)
      return {
        body: Readable.from('practice_id,sale_id,sale_item_id,item_amount\n4204,9,9,115.00\n'),
        contentLength: 60,
      }
    })
    const update = vi.fn()
    const ds = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrInvoice' || entity.name === 'CdrLineItem' || entity.name === 'CdrPayment') {
          return { count: async () => 1 }
        }
        if (entity.name === 'OrgEhrConnection') {
          return {
            update,
            findOne: async () => ({ billingRemapCursorFileId: null, billingRemapCursorRow: null }),
          }
        }
        if (entity.name === 'CdrInboundFile') {
          return catalogFileQb(async () => [LINE_ITEM_CATALOG_FILE])
        }
        return {}
      },
      createQueryRunner: () => ({
        connect: async () => {},
        startTransaction: async () => {},
        commitTransaction: async () => {},
        rollbackTransaction: async () => {},
        release: async () => {},
        isTransactionActive: true,
        manager: {
          getRepository: () => ({
            findOne: async () => {
              throw new Error('foreign practice_id must not resolve lines')
            },
            find: async () => [],
            save,
          }),
        },
      }),
    }
    const result = await remapBillingIdsForOrg({
      dataSource: ds as never,
      orgId: 1,
      ehrSystem: 1,
      sunoPracticeId: '1663',
      connectionId: 9,
      billingIdsRemappedAt: null,
      splitGet: { getObjectStreamByKey, getArchiveObjectStreamByKey },
      deadlineMs: Date.now() + 60_000,
      now: () => new Date('2026-09-09T18:00:00.000Z'),
      onHeartbeat: async () => {},
    })
    expect(result.status).toBe('finished')
    expect(save).not.toHaveBeenCalled()
    expect(getObjectStreamByKey).toHaveBeenCalledWith(
      'cdr/suno/split/1663/line_item/a.csv',
      '1663',
    )
    expect(getArchiveObjectStreamByKey).toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ billingIdsRemappedAt: expect.any(Date) }),
    )
  })
})
