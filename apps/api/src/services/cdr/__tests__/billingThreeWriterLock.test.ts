import { describe, expect, it, vi } from 'vitest'
import { CdrInvoice } from '../../../entities/CdrInvoice'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrPayment } from '../../../entities/CdrPayment'
import { CdrBillingCsvImportService } from '../CdrBillingCsvImportService'
import { CdrPaymentsCsvImportService } from '../CdrPaymentsCsvImportService'
import { OrgIngestBusyError } from '../ingestRunRegistry'
import {
  kindsCountedTowardInProgressFeed,
  shouldSkipSaleItemHarvest,
} from '../billingRemapGate'
import { isBillingUiReportUpdateOnly, canMergeUiReportOntoBillingFact } from '../billingUiReportMode'
import {
  lineEhrIdForCsvLine,
  parseSunoLineItemsCsv,
  SUNO_LINE_ITEMS_CSV_COLUMNS,
} from '../../../cdr/adapters/suno/sunoLineItemsCsvParser'
import {
  parseSunoPaymentsCsv,
  paymentEhrIdForCsvRow,
  SUNO_PAYMENTS_CSV_COLUMNS,
} from '../../../cdr/adapters/suno/sunoPaymentsCsvParser'
import type { Org } from '../../../entities/Org'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { FEED_DISPATCH_KINDS } from '../sunoFeed/feedImportConstants'
import { SAGE_BILLING_KINDS } from '@quiver/types'

function billingCsvLine(values: Partial<Record<string, string>>): string {
  return SUNO_LINE_ITEMS_CSV_COLUMNS.map((col) => values[col] ?? '').join(',')
}

function paymentCsvLine(
  values: Partial<Record<(typeof SUNO_PAYMENTS_CSV_COLUMNS)[number], string>>,
): string {
  return SUNO_PAYMENTS_CSV_COLUMNS.map((col) => values[col] ?? '').join(',')
}

const LINE_HEADER = SUNO_LINE_ITEMS_CSV_COLUMNS.join(',')
const PAY_HEADER = SUNO_PAYMENTS_CSV_COLUMNS.join(',')

const LINE_CSV = [
  LINE_HEADER,
  billingCsvLine({
    'Invoice No.': '9001',
    'Service Date': '05/11/2026',
    Status: 'Completed',
    Clinic: 'Main',
    'Patient ID': '501',
    Item: 'Service A',
    Type: 'Service',
    Quantity: '1',
    'Line Total': '$100.00',
  }),
].join('\n')

const PAY_CSV = [
  PAY_HEADER,
  paymentCsvLine({
    'Invoice Number': '9001',
    Date: '05/11/2026',
    Clinic: 'Main',
    'Patient ID': '501',
    'Patient First Name': 'Jane',
    'Patient Last Name': 'Doe',
    'Payer Type': 'Patient',
    'Payment Method': 'Cash',
    'Charge ID': 'ch_pay_1',
    'Transaction Type': 'Payment',
    Amount: '$100.00',
  }),
].join('\n')

describe('billing UI-report mode helpers', () => {
  it('is update-only after any stamp, including no-op, and during the 6a window', () => {
    expect(
      isBillingUiReportUpdateOnly({ billingIdsRemappedAt: new Date(), hasBillingFacts: false }),
    ).toBe(true)
    expect(isBillingUiReportUpdateOnly({ billingIdsRemappedAt: null, hasBillingFacts: true })).toBe(
      true,
    )
    expect(isBillingUiReportUpdateOnly({ billingIdsRemappedAt: null, hasBillingFacts: false })).toBe(
      false,
    )
  })

  it('merges only when legacy_ehr_id is set', () => {
    expect(canMergeUiReportOntoBillingFact('9001:abc')).toBe(true)
    expect(canMergeUiReportOntoBillingFact(null)).toBe(false)
    expect(canMergeUiReportOntoBillingFact('')).toBe(false)
  })
})

describe('sale-item harvest skip and heavy lease vs remap gate', () => {
  it('skips sale-item harvest while stamp is null and billing facts exist', () => {
    expect(
      shouldSkipSaleItemHarvest({ billingIdsRemappedAt: null, hasBillingFacts: true }),
    ).toBe(true)
    expect(
      shouldSkipSaleItemHarvest({ billingIdsRemappedAt: null, hasBillingFacts: false }),
    ).toBe(false)
    expect(
      shouldSkipSaleItemHarvest({
        billingIdsRemappedAt: new Date(),
        hasBillingFacts: true,
      }),
    ).toBe(false)
  })

  it('does not count ungated billing kinds toward the in-progress feed lease', () => {
    const beforeStamp = kindsCountedTowardInProgressFeed(null)
    for (const kind of SAGE_BILLING_KINDS) {
      expect(beforeStamp).not.toContain(kind)
    }
    expect(beforeStamp).not.toContain('hearing_aid')
    expect(kindsCountedTowardInProgressFeed(new Date())).toEqual([...FEED_DISPATCH_KINDS])
    expect(kindsCountedTowardInProgressFeed(new Date())).toContain('hearing_aid')
  })
})

describe('CdrBillingCsvImportService after stamp', () => {
  function parsedInvoice() {
    return parseSunoLineItemsCsv(LINE_CSV).invoices[0]!
  }

  async function runGroup(opts: {
    existingInvoice: Record<string, unknown> | null
    lines: Array<Record<string, unknown>>
    lineFindOne?: (where: Record<string, unknown>) => Record<string, unknown> | null
  }) {
    const invoice = parsedInvoice()
    const invoiceCreate = vi.fn((row: object) => row)
    const invoiceSave = vi.fn(async (row: object) => ({ id: 'inv1', ...row }))
    const lineCreate = vi.fn((row: object) => row)
    const lineSave = vi.fn(async (row: { id?: string }) => ({ id: row.id ?? 'new-line', ...row }))
    const deactivated: Array<Record<string, unknown>> = []

    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap1',
      wasNew: true,
    })
    vi.spyOn(await import('../../audit/AuditLogWriter.js'), 'appendAuditEvent').mockResolvedValue(
      undefined,
    )

    const dataSource = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<void>) => {
        const manager = {
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'CdrPatient' || entity === CdrPatient) {
              return { findOne: vi.fn(async () => ({ id: 99, ehrId: '501' })) }
            }
            if (entity.name === 'CdrInvoice' || entity === CdrInvoice) {
              return {
                findOne: vi.fn(async () => opts.existingInvoice),
                create: invoiceCreate,
                save: invoiceSave,
              }
            }
            if (entity.name === 'CdrLineItem' || entity === CdrLineItem) {
              return {
                findOne: vi.fn(async (q: { where?: Record<string, unknown> }) => {
                  if (opts.lineFindOne != null) return opts.lineFindOne(q.where ?? {})
                  const ehrId = q.where?.ehrId
                  const legacy = q.where?.legacyEhrId
                  return (
                    opts.lines.find(
                      (l) =>
                        (ehrId != null && l.ehrId === ehrId) ||
                        (legacy != null && l.legacyEhrId === legacy),
                    ) ?? null
                  )
                }),
                find: vi.fn(async () => opts.lines.filter((l) => l.deactivatedAt == null)),
                create: lineCreate,
                save: vi.fn(async (row: Record<string, unknown>) => {
                  if (row.deactivatedAt != null) deactivated.push(row)
                  return lineSave(row)
                }),
              }
            }
            return { findOne: vi.fn(async () => null), find: vi.fn(async () => []), create: vi.fn() }
          },
        }
        await fn(manager)
      }),
    }

    const service = new CdrBillingCsvImportService({ dataSource: dataSource as never }) as unknown as {
      importInvoiceGroup: (
        org: Org,
        run: CdrIngestionRun,
        invoice: ReturnType<typeof parsedInvoice>,
        counts: {
          invoice: { seen: number; written: number; skipped: number }
          line_item: { seen: number; written: number; skipped: number }
        },
        cache: { locationByName: Map<string, number>; staffByName: Map<string, number> },
        uiReport: { updateOnly: boolean },
      ) => Promise<void>
    }
    const counts = {
      invoice: { seen: 1, written: 0, skipped: 0 },
      line_item: { seen: 1, written: 0, skipped: 0 },
    }
    await service.importInvoiceGroup(
      { id: 10, ehrSystem: 1 } as Org,
      { id: '1', actorUserId: 5 } as CdrIngestionRun,
      invoice,
      counts,
      { locationByName: new Map(), staffByName: new Map() },
      { updateOnly: true },
    )
    return { counts, invoiceCreate, invoiceSave, lineCreate, lineSave, deactivated, invoice }
  }

  it('cannot seed a new invoice or lines after a no-op stamp', async () => {
    const { counts, invoiceCreate, lineCreate } = await runGroup({
      existingInvoice: null,
      lines: [],
    })
    expect(counts.invoice.skipped).toBe(1)
    expect(counts.line_item.skipped).toBe(1)
    expect(invoiceCreate).not.toHaveBeenCalled()
    expect(lineCreate).not.toHaveBeenCalled()
  })

  it('sweeps only remapped lines and leaves a feed-only sibling active', async () => {
    const invoice = parsedInvoice()
    const synthetic = lineEhrIdForCsvLine(invoice.id, invoice.lines[0]!)
    const remapped = {
      id: 'line-remap',
      ehrId: '555001',
      legacyEhrId: synthetic,
      invoiceId: 'inv1',
      deactivatedAt: null,
    }
    const feedOnly = {
      id: 'line-feed',
      ehrId: '555002',
      legacyEhrId: null,
      invoiceId: 'inv1',
      deactivatedAt: null,
    }
    const { deactivated, lineCreate } = await runGroup({
      existingInvoice: { id: 'inv1', ehrId: '9001' },
      lines: [remapped, feedOnly],
    })
    expect(lineCreate).not.toHaveBeenCalled()
    expect(deactivated.map((r) => r.id)).not.toContain('line-feed')
  })

  it('does not sweep the invoice when any line is skipped', async () => {
    const leftover = {
      id: 'line-other',
      ehrId: '555099',
      legacyEhrId: '9001:other',
      invoiceId: 'inv1',
      deactivatedAt: null,
    }
    const stillSynthetic = {
      id: 'line-syn',
      ehrId: lineEhrIdForCsvLine(parsedInvoice().id, parsedInvoice().lines[0]!),
      legacyEhrId: null,
      invoiceId: 'inv1',
      deactivatedAt: null,
    }
    const { deactivated } = await runGroup({
      existingInvoice: { id: 'inv1', ehrId: '9001' },
      lines: [leftover, stillSynthetic],
    })
    expect(deactivated).toEqual([])
  })

  it('omits deactivatedAt and totalAmountCents on the invoice partial after stamp', async () => {
    const invoice = parsedInvoice()
    const synthetic = lineEhrIdForCsvLine(invoice.id, invoice.lines[0]!)
    const { invoiceSave } = await runGroup({
      existingInvoice: {
        id: 'inv1',
        ehrId: '9001',
        deactivatedAt: new Date('2026-03-01T00:00:00.000Z'),
        totalAmountCents: '999',
      },
      lines: [
        {
          id: 'line-remap',
          ehrId: '555001',
          legacyEhrId: synthetic,
          invoiceId: 'inv1',
          deactivatedAt: null,
        },
      ],
    })
    const saved = invoiceSave.mock.calls[0]![0] as Record<string, unknown>
    expect(saved.deactivatedAt).toEqual(new Date('2026-03-01T00:00:00.000Z'))
    expect(saved.totalAmountCents).toBe('999')
  })

  it('skips a still-synthetic row (ehr_id matches, legacy_ehr_id null) instead of merging', async () => {
    const invoice = parsedInvoice()
    const synthetic = lineEhrIdForCsvLine(invoice.id, invoice.lines[0]!)
    const { lineSave, lineCreate, counts } = await runGroup({
      existingInvoice: { id: 'inv1', ehrId: '9001' },
      lines: [
        {
          id: 'line-syn',
          ehrId: synthetic,
          legacyEhrId: null,
          invoiceId: 'inv1',
          description: 'keep-me',
          deactivatedAt: null,
        },
      ],
    })
    expect(counts.line_item.skipped).toBe(1)
    expect(lineCreate).not.toHaveBeenCalled()
    expect(lineSave).not.toHaveBeenCalled()
  })

  it('does not insert a synthetic sibling next to a remapped line', async () => {
    const invoice = parsedInvoice()
    const synthetic = lineEhrIdForCsvLine(invoice.id, invoice.lines[0]!)
    const { lineCreate } = await runGroup({
      existingInvoice: { id: 'inv1', ehrId: '9001' },
      lines: [
        {
          id: 'line-remap',
          ehrId: '555001',
          legacyEhrId: synthetic,
          invoiceId: 'inv1',
          deactivatedAt: null,
        },
      ],
    })
    expect(lineCreate).not.toHaveBeenCalled()
  })

  it('cannot merge onto a feed-native line', async () => {
    const { lineCreate, lineSave, counts } = await runGroup({
      existingInvoice: { id: 'inv1', ehrId: '9001' },
      lines: [
        {
          id: 'line-feed',
          ehrId: '555001',
          legacyEhrId: null,
          invoiceId: 'inv1',
          deactivatedAt: null,
        },
      ],
    })
    expect(counts.line_item.skipped).toBe(1)
    expect(lineCreate).not.toHaveBeenCalled()
    expect(lineSave).not.toHaveBeenCalled()
  })
})

describe('CdrPaymentsCsvImportService after stamp', () => {
  it('does not insert a payment when the invoice or remapped row is missing', async () => {
    const parsed = parseSunoPaymentsCsv(PAY_CSV)
    const paymentCreate = vi.fn((row: object) => row)
    const paymentSave = vi.fn(async (row: object) => row)

    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap1',
      wasNew: true,
    })

    const dataSource = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<void>) => {
        const manager = {
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'CdrPatient') {
              return { findOne: vi.fn(async () => ({ id: 99, ehrId: '501' })) }
            }
            if (entity.name === 'CdrInvoice') {
              return { findOne: vi.fn(async () => null) }
            }
            if (entity.name === 'CdrPayment' || entity === CdrPayment) {
              return {
                findOne: vi.fn(async () => null),
                create: paymentCreate,
                save: paymentSave,
              }
            }
            return { findOne: vi.fn(async () => null), find: vi.fn(async () => []) }
          },
        }
        await fn(manager)
      }),
    }

    const service = new CdrPaymentsCsvImportService({
      dataSource: dataSource as never,
    }) as unknown as {
      importPaymentRow: (
        org: Org,
        run: CdrIngestionRun,
        payment: (typeof parsed.payments)[number],
        counts: { payment: { seen: number; written: number; skipped: number } },
        cache: { locationByName: Map<string, number>; staffByName: Map<string, number> },
        uiReport: { updateOnly: boolean },
      ) => Promise<void>
    }
    const counts = { payment: { seen: 1, written: 0, skipped: 0 } }
    await service.importPaymentRow(
      { id: 10, ehrSystem: 1 } as Org,
      { id: '1', actorUserId: 5 } as CdrIngestionRun,
      parsed.payments[0]!,
      counts,
      { locationByName: new Map(), staffByName: new Map() },
      { updateOnly: true },
    )
    expect(counts.payment.skipped).toBe(1)
    expect(paymentCreate).not.toHaveBeenCalled()
  })

  it('merges a remapped payment found by namespaced ehr_id when legacy is the invoice occurrence', async () => {
    const parsed = parseSunoPaymentsCsv(PAY_CSV)
    const remapped = {
      id: 'pay1',
      ehrId: `payment:${parsed.payments[0]!.charge_id}`,
      legacyEhrId: '9001:1',
      chargeId: null as string | null,
      deactivatedAt: null as Date | null,
    }
    const paymentSave = vi.fn(async (row: object) => row)
    const findOne = vi.fn(async ({ where }: { where: { ehrId?: string; legacyEhrId?: string; chargeId?: string } }) => {
      if (where.ehrId === remapped.ehrId) return remapped
      return null
    })

    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap1',
      wasNew: false,
    })

    const dataSource = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<void>) => {
        const manager = {
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'CdrPatient') {
              return { findOne: vi.fn(async () => ({ id: 99, ehrId: '501' })) }
            }
            if (entity.name === 'CdrInvoice') {
              return { findOne: vi.fn(async () => ({ id: 'inv1', ehrId: '9001' })) }
            }
            if (entity.name === 'CdrLineItem') {
              return { find: vi.fn(async () => []) }
            }
            if (entity.name === 'CdrPayment' || entity === CdrPayment) {
              return {
                findOne,
                create: vi.fn(),
                save: paymentSave,
              }
            }
            return { findOne: vi.fn(async () => null), find: vi.fn(async () => []) }
          },
        }
        await fn(manager)
      }),
    }

    const service = new CdrPaymentsCsvImportService({
      dataSource: dataSource as never,
    }) as unknown as {
      importPaymentRow: (
        org: Org,
        run: CdrIngestionRun,
        payment: (typeof parsed.payments)[number],
        counts: { payment: { seen: number; written: number; skipped: number } },
        cache: { locationByName: Map<string, number>; staffByName: Map<string, number> },
        uiReport: { updateOnly: boolean },
      ) => Promise<void>
    }
    const counts = { payment: { seen: 1, written: 0, skipped: 0 } }
    await service.importPaymentRow(
      { id: 10, ehrSystem: 1 } as Org,
      { id: '1', actorUserId: 5 } as CdrIngestionRun,
      parsed.payments[0]!,
      counts,
      { locationByName: new Map(), staffByName: new Map() },
      { updateOnly: true },
    )
    expect(counts.payment.skipped).toBe(0)
    expect(paymentSave).toHaveBeenCalled()
    expect(findOne.mock.calls.some((call) => call[0]?.where?.ehrId === remapped.ehrId)).toBe(true)
  })

  it('omits deactivatedAt on a remapped payment merge', async () => {
    const parsed = parseSunoPaymentsCsv(PAY_CSV)
    const synthetic = paymentEhrIdForCsvRow(parsed.payments[0]!)
    const existing = {
      id: 'pay1',
      ehrId: 'payment:88',
      legacyEhrId: synthetic,
      deactivatedAt: new Date('2026-03-01T00:00:00.000Z'),
    }
    const paymentSave = vi.fn(async (row: object) => row)

    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap1',
      wasNew: false,
    })

    const dataSource = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<void>) => {
        const manager = {
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'CdrPatient') {
              return { findOne: vi.fn(async () => ({ id: 99, ehrId: '501' })) }
            }
            if (entity.name === 'CdrInvoice') {
              return { findOne: vi.fn(async () => ({ id: 'inv1', ehrId: '9001' })) }
            }
            if (entity.name === 'CdrLineItem') {
              return { find: vi.fn(async () => []) }
            }
            if (entity.name === 'CdrPayment' || entity === CdrPayment) {
              return {
                findOne: vi.fn(async () => existing),
                create: vi.fn(),
                save: paymentSave,
              }
            }
            return { findOne: vi.fn(async () => null), find: vi.fn(async () => []) }
          },
        }
        await fn(manager)
      }),
    }

    const service = new CdrPaymentsCsvImportService({
      dataSource: dataSource as never,
    }) as unknown as {
      importPaymentRow: (
        org: Org,
        run: CdrIngestionRun,
        payment: (typeof parsed.payments)[number],
        counts: { payment: { seen: number; written: number; skipped: number } },
        cache: { locationByName: Map<string, number>; staffByName: Map<string, number> },
        uiReport: { updateOnly: boolean },
      ) => Promise<void>
    }
    await service.importPaymentRow(
      { id: 10, ehrSystem: 1 } as Org,
      { id: '1', actorUserId: 5 } as CdrIngestionRun,
      parsed.payments[0]!,
      { payment: { seen: 1, written: 0, skipped: 0 } },
      { locationByName: new Map(), staffByName: new Map() },
      { updateOnly: true },
    )
    const saved = paymentSave.mock.calls[0]![0] as Record<string, unknown>
    expect(saved.deactivatedAt).toEqual(new Date('2026-03-01T00:00:00.000Z'))
    expect(saved.ehrId).toBe('payment:88')
  })
})

describe('UI-report 409 while ingest mutex is held', () => {
  it('refuses a Line Items import when a running ingest exists', async () => {
    const dataSource = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrIngestionRun') {
          return { findOne: vi.fn(async () => ({ id: '9' })) }
        }
        if (entity.name === 'Org') {
          return { findOneByOrFail: vi.fn(async () => ({ id: 10, ehrSystem: 1 })) }
        }
        return { findOne: vi.fn(async () => null) }
      },
    }
    vi.spyOn(await import('../../cdrAccess.js'), 'assertOrgEligibleForCdrWrite').mockResolvedValue(
      undefined,
    )
    const service = new CdrBillingCsvImportService({ dataSource: dataSource as never })
    await expect(
      service.runBillingCsvImport({
        orgId: 10,
        actorUserId: 5,
        fileName: 'lines.csv',
        csvText: LINE_CSV,
      }),
    ).rejects.toBeInstanceOf(OrgIngestBusyError)
  })
})
