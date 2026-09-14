import { describe, expect, it, vi } from 'vitest'
import { EHR_SYSTEM_BY_KEY } from '@quiver/types'
import type { CdrIngestionRun } from '../../../../entities/CdrIngestionRun'
import type { Org } from '../../../../entities/Org'
import type { OrgEhrConnection } from '../../../../entities/OrgEhrConnection'
import {
  agePendingWindows,
  canConsumeWindow,
  fileApplyOutcome,
} from '../../ingestGraph'
import { remapBillingIdsForOrg } from '../remapBillingIds'
import {
  hashSunoLineItemFeedRow,
  hashSunoPaymentFeedRow,
  hashSunoSaleFeedRow,
} from '../feedHash'
import { eofImportPersist, shouldAgeBillingWindowFromNightKey } from '../feedImportResult'
import { importPendingFeedFiles } from '../importPendingFeedFiles'
import * as importPatientFile from '../importPatientFile'
import {
  MissingFeedUpdatedAtError,
  projectCdrAdjustmentFromSunoFeedRow,
  projectCdrInvoiceFromSunoSaleFeedRow,
  projectCdrLineItemFromSunoFeedRow,
  projectCdrPaymentFromSunoPaymentFeedRow,
  projectCdrPaymentFromSunoRefundFeedRow,
} from '../projectBillingFeed'

vi.mock('../remapBillingIds', () => ({
  remapBillingIdsForOrg: vi.fn(async () => ({ status: 'vcp-skip' })),
}))

const remapMock = vi.mocked(remapBillingIdsForOrg)

function chainQb(getMany: () => Promise<unknown[]>) {
  const qb: Record<string, unknown> = {}
  const self = () => qb
  for (const method of ['innerJoinAndSelect', 'where', 'andWhere', 'orderBy']) {
    qb[method] = vi.fn(self)
  }
  qb.getMany = getMany
  return qb
}

describe('sale / line / payment / refund / adjustment projectors', () => {
  it('sale omits totalAmountCents, maps Title Case status, and throws without updated_at', () => {
    const headers = [
      'practice_id',
      'sale_id',
      'patient_id',
      'sale_service_date',
      'status',
      'claim_status',
      'payment_source',
      'payment_source_name',
      'referral_source',
      'sub_referral_source',
      'created_by',
      'sale_total',
      'sale_updated_at',
      'sale_discarded_at',
    ]
    const fields = [
      '1663',
      '9001',
      '501',
      '09/04/2026',
      'Completed',
      'Paid',
      'Private Pay',
      'Private Pay',
      'Internet',
      'Campaign',
      'Beth',
      '115.00',
      '2026-09-04T04:00:00+00:00',
      '',
    ]
    const projected = projectCdrInvoiceFromSunoSaleFeedRow(headers, fields)
    expect('error' in projected).toBe(false)
    if ('error' in projected) return
    expect(projected.ehrId).toBe('9001')
    expect(projected.status).toBe('completed')
    expect(projected.claimStatus).toBe('Paid')
    expect(projected.totalAmountCents).toBeUndefined()
    expect(projected.managedCarePlan).toBeUndefined()
    expect(projected.insurancePolicy).toBeUndefined()

    expect(() =>
      projectCdrInvoiceFromSunoSaleFeedRow(
        headers.filter((h) => h !== 'sale_updated_at'),
        fields.filter((_, i) => headers[i] !== 'sale_updated_at'),
      ),
    ).toThrow(MissingFeedUpdatedAtError)
  })

  it('line_item projects type/warranty/tags and never amount_adjusted', () => {
    const headers = [
      'practice_id',
      'sale_item_id',
      'sale_id',
      'item',
      'item_type',
      'item_subtype',
      'sale_assigned_tags',
      'patient_product_manufacturer_warranty_expiration_date',
      'amount_adjusted',
      'amount_paid',
      'item_amount',
      'item_price',
      'item_quantity',
      'item_cpt_code',
      'item_taxable',
      'item_tax_amount',
      'item_delivered_at',
      'item_updated_at',
      'item_discarded_at',
    ]
    const fields = [
      '1663',
      '555',
      '9001',
      'Receiver',
      'Hearing Aid',
      'RIC',
      'promo',
      '01/01/2028',
      '12.00',
      '10.00',
      '115.00',
      '115.00',
      '1.00',
      'V5261',
      'true',
      '0.00',
      '09/04/2026',
      '2026-09-04T04:00:00+00:00',
      '',
    ]
    const projected = projectCdrLineItemFromSunoFeedRow(headers, fields)
    expect('error' in projected).toBe(false)
    if ('error' in projected) return
    expect(projected.ehrId).toBe('555')
    expect(projected.description).toBe('Receiver')
    expect(projected.itemType).toBe('Hearing Aid')
    expect(projected.itemSubtype).toBe('RIC')
    expect(projected.assignedTags).toBe('promo')
    expect(projected.lineAmountPaidCents).toBe('1000')
    expect(projected.totalAmountCents).toBe('11500')
    expect(projected.unitAmountCents).toBe('11500')
    expect(projected.quantity).toBe('1.00')
    expect(projected.cptCode).toBe('V5261')
    expect(projected.taxable).toBe(true)
    expect(projected.deliveredAt?.toISOString()).toBe('2026-09-04T00:00:00.000Z')
    expect(projected.lineAmountAdjustedCents).toBeUndefined()
    expect(projected).not.toHaveProperty('patientResponsibilityCents')
    expect(projected).not.toHaveProperty('insurerResponsibilityCents')
    expect(projected).not.toHaveProperty('billable')
  })

  it('namespaces payment and refund ehr_id; adjustment uses feed id', () => {
    const pay = projectCdrPaymentFromSunoPaymentFeedRow(
      [
        'practice_id',
        'payment_id',
        'sale_id',
        'payment_amount',
        'payment_updated_at',
        'payment_discarded_at',
      ],
      ['1663', '88', '9001', '49.00', '2026-09-04T04:00:00+00:00', ''],
    )
    expect('error' in pay).toBe(false)
    if ('error' in pay) return
    expect(pay.ehrId).toBe('payment:88')
    expect(pay.transactionType).toBe('payment')
    expect(pay.amountCents).toBe('4900')

    const refund = projectCdrPaymentFromSunoRefundFeedRow(
      [
        'practice_id',
        'refund_id',
        'sale_id',
        'amount',
        'refund_reason',
        'payment_method',
        'region',
        'refund_updated_at',
        'refund_discarded_at',
      ],
      ['1663', '9', '9001', '20.00', 'Returned', 'Check', 'Midwest', '2026-09-04T04:00:00+00:00', ''],
    )
    expect('error' in refund).toBe(false)
    if ('error' in refund) return
    expect(refund.ehrId).toBe('refund:9')
    expect(refund.transactionType).toBe('refund')
    expect(refund.refundReason).toBe('Returned')
    expect(refund.amountCents).toBe('2000')
    expect(refund.paymentMethod).toBe('Check')
    expect(refund.region).toBe('Midwest')

    const adj = projectCdrAdjustmentFromSunoFeedRow(
      [
        'practice_id',
        'adjustment_id',
        'sale_id',
        'amount',
        'description',
        'adjustment_updated_at',
        'adjustment_discarded_at',
      ],
      ['1663', '3', '9001', '-5.00', 'Writeoff', '2026-09-04T04:00:00+00:00', ''],
    )
    expect('error' in adj).toBe(false)
    if ('error' in adj) return
    expect(adj.ehrId).toBe('3')
    expect(adj.description).toBe('Writeoff')
    expect(adj.amountCents).toBe('-500')
  })
})

describe('billing feed hash', () => {
  it('includes discarded_at and excludes record stamps', () => {
    const headers = [
      'practice_id',
      'sale_id',
      'patient_id',
      'status',
      'sale_updated_at',
      'sale_created_at',
      'sale_discarded_at',
    ]
    const base = ['1663', '9001', '501', 'Completed', '2026-09-04T04:00:00+00:00', '2026-09-01T00:00:00+00:00', '']
    const laterStamp = [
      '1663',
      '9001',
      '501',
      'Completed',
      '2026-09-08T04:00:00+00:00',
      '2026-09-01T00:00:00+00:00',
      '',
    ]
    const discarded = [
      '1663',
      '9001',
      '501',
      'Completed',
      '2026-09-04T04:00:00+00:00',
      '2026-09-01T00:00:00+00:00',
      '2026-09-09T00:00:00+00:00',
    ]
    expect(hashSunoSaleFeedRow(headers, base).hex).toBe(hashSunoSaleFeedRow(headers, laterStamp).hex)
    expect(hashSunoSaleFeedRow(headers, base).hex).not.toBe(hashSunoSaleFeedRow(headers, discarded).hex)

    const lineHeaders = [
      'practice_id',
      'sale_item_id',
      'sale_id',
      'item_updated_at',
      'item_discarded_at',
    ]
    expect(hashSunoLineItemFeedRow(lineHeaders, ['1663', '1', '9', '2026-09-04T00:00:00+00:00', '']).hex).not.toBe(
      hashSunoLineItemFeedRow(lineHeaders, ['1663', '1', '9', '2026-09-04T00:00:00+00:00', '2026-09-09T00:00:00+00:00'])
        .hex,
    )
    expect(hashSunoPaymentFeedRow(
      ['practice_id', 'payment_id', 'sale_id', 'payment_updated_at', 'payment_discarded_at'],
      ['1663', '8', '9', '2026-09-04T00:00:00+00:00', ''],
    ).hex).not.toBe(
      hashSunoPaymentFeedRow(
        ['practice_id', 'payment_id', 'sale_id', 'payment_updated_at', 'payment_discarded_at'],
        ['1663', '8', '9', '2026-09-04T00:00:00+00:00', '2026-09-09T00:00:00+00:00'],
      ).hex,
    )
  })
})

describe('billing window aging and header-only', () => {
  it('does not age a never-importing billing file from the night key', () => {
    expect(
      shouldAgeBillingWindowFromNightKey({
        billingIdsRemappedAt: null,
        importStatus: null,
      }),
    ).toBe(false)
    expect(
      shouldAgeBillingWindowFromNightKey({
        billingIdsRemappedAt: new Date('2026-09-09T00:00:00.000Z'),
        importStatus: null,
      }),
    ).toBe(false)
    expect(
      shouldAgeBillingWindowFromNightKey({
        billingIdsRemappedAt: new Date('2026-09-09T00:00:00.000Z'),
        importStatus: 'importing',
      }),
    ).toBe(true)
    expect(
      shouldAgeBillingWindowFromNightKey({
        billingIdsRemappedAt: new Date('2026-09-09T00:00:00.000Z'),
        importStatus: 'importing',
        reprocessRequestedAt: new Date('2026-09-14T00:00:00.000Z'),
        importedAt: null,
      }),
    ).toBe(false)
    expect(
      shouldAgeBillingWindowFromNightKey({
        billingIdsRemappedAt: new Date('2026-09-09T00:00:00.000Z'),
        importStatus: 'consumed',
        reprocessRequestedAt: new Date('2026-09-14T00:00:00.000Z'),
        importedAt: new Date('2026-09-15T00:00:00.000Z'),
      }),
    ).toBe(true)

    const firstEof = eofImportPersist({
      headerError: false,
      agedGap: false,
      deferred: 0,
      windowConsumed: true,
      canConsume: true,
    })
    expect(firstEof).toEqual({ importStatus: 'consumed', resetCursor: false })

    const agedWouldGap = agePendingWindows(
      [{ kind: 'sale', windowFrom: new Date('2026-08-01T00:00:00.000Z'), status: 'pending' }],
      new Date('2026-09-09T00:00:00.000Z'),
    )
    expect(agedWouldGap[0]?.status).toBe('gap')
    expect(
      eofImportPersist({
        headerError: false,
        agedGap: false,
        deferred: 0,
        windowConsumed: true,
        canConsume: true,
      }).importStatus,
    ).toBe('consumed')
  })

  it('header-only billing consumes and does not block a later night', () => {
    const headerOnly = fileApplyOutcome({ rowCount: 0, hardEdgeMisses: 0 })
    expect(headerOnly.windowConsumed).toBe(true)
    const olderConsumed = eofImportPersist({
      headerError: false,
      agedGap: false,
      deferred: 0,
      windowConsumed: headerOnly.windowConsumed,
      canConsume: true,
    })
    expect(olderConsumed.importStatus).toBe('consumed')
    expect(
      canConsumeWindow(
        [
          {
            kind: 'sale',
            windowFrom: new Date('2026-09-04T00:00:00.000Z'),
            status: 'consumed',
          },
        ],
        { kind: 'sale', windowFrom: new Date('2026-09-07T00:00:00.000Z') },
      ),
    ).toBe(true)
  })
})

describe('walker billing dispatch gate', () => {
  it('does not dispatch billing kinds while the remap stamp is null and facts exist', async () => {
    remapMock.mockResolvedValue({ status: 'vcp-skip' })
    const suno = EHR_SYSTEM_BY_KEY.get('suno')!.code
    const saleFile = {
      id: 9,
      slug: 'saleslug123456789012345678',
      kind: 'sale',
      status: 'ok',
      splitS3Key: 'cdr/suno/split/1663/sale/2026_09_04_v1.csv',
      sunoPracticeId: '1663',
      rowCount: 1,
      importStatus: null,
      importCursorRow: null,
      drop: {
        status: 'ok',
        deliveryId: '2026_09_04_04_01_56',
      },
    }
    const splitGet = {
      getObjectStreamByKey: async () => {
        throw new Error('billing must not dispatch while stamp is null')
      },
    }
    await importPendingFeedFiles({
      dataSource: {
        getRepository: () => ({
          createQueryBuilder: () => chainQb(async () => [saleFile]),
        }),
      } as never,
      org: { id: 1, ehrPracticeId: '1663', ehrSystem: suno } as Org,
      connection: {
        id: 1,
        patientCsvImportedAt: new Date(),
        billingIdsRemappedAt: null,
      } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet,
      onHeartbeat: async () => {},
      now: () => new Date('2026-09-09T18:00:00.000Z'),
    })
    expect(remapMock).toHaveBeenCalled()
  })

  it('continues the walker after a 6a budget-stop', async () => {
    remapMock.mockResolvedValue({ status: 'budget-stop' })
    const importPatient = vi.spyOn(importPatientFile, 'importPatientFeedFile').mockResolvedValue({
      reachedEof: true,
      applied: 1,
      deferred: 0,
      rowErrors: 0,
      unattached: 0,
      skipped: 0,
      lastProcessedRow: 0,
      headerError: null,
    })
    vi.spyOn(importPatientFile, 'setPatientCsvGateIfNeeded').mockResolvedValue()
    const suno = EHR_SYSTEM_BY_KEY.get('suno')!.code
    const patientFile = {
      id: 3,
      slug: 'patslug1234567890123456789',
      kind: 'patient',
      status: 'ok',
      splitS3Key: 'cdr/suno/split/1663/patient/2026_09_04_v1.csv',
      sunoPracticeId: '1663',
      rowCount: 1,
      importStatus: null,
      importCursorRow: null,
      importedAt: null,
      drop: {
        status: 'ok',
        deliveryId: '2026_09_04_04_01_56',
      },
    }
    await importPendingFeedFiles({
      dataSource: {
        getRepository: () => ({
          createQueryBuilder: () => chainQb(async () => [patientFile]),
        }),
        transaction: async (fn: (m: { getRepository: () => { update: () => Promise<void> } }) => Promise<void>) => {
          await fn({ getRepository: () => ({ update: async () => {} }) })
        },
      } as never,
      org: { id: 1, ehrPracticeId: '1663', ehrSystem: suno } as Org,
      connection: {
        id: 1,
        patientCsvImportedAt: null,
        billingIdsRemappedAt: null,
      } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet: {
        getObjectStreamByKey: async () => {
          throw new Error('patient import is mocked')
        },
      },
      onHeartbeat: async () => {},
      now: () => new Date('2026-09-09T18:00:00.000Z'),
    })
    expect(remapMock).toHaveBeenCalled()
    expect(importPatient).toHaveBeenCalled()
  })
})
