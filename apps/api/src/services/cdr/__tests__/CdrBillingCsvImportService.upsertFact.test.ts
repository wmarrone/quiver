import { describe, expect, it, vi } from 'vitest'
import { CdrInvoice } from '../../../entities/CdrInvoice'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrBillingCsvImportService } from '../CdrBillingCsvImportService'
import {
  lineEhrIdForCsvLine,
  parseSunoLineItemsCsv,
  SUNO_LINE_ITEMS_CSV_COLUMNS,
} from '../../../cdr/adapters/suno/sunoLineItemsCsvParser'
import type { Org } from '../../../entities/Org'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'

type UpsertFactFn = (
  manager: { getRepository: (entity: { name?: string }) => unknown },
  entity: unknown,
  orgId: number,
  ehrSystem: number,
  partial: Record<string, unknown>,
  captureId: string,
) => Promise<{ isNew: boolean; id: string | number | null }>

function makeRepo(existing: Record<string, unknown> | null) {
  const save = vi.fn(async (row: object) => ({ id: existing?.id ?? 'new1', ...row }))
  const create = vi.fn((row: object) => row)
  const findOne = vi.fn(async () => existing)
  return { save, create, findOne, manager: { getRepository: () => ({ findOne, create, save }) } }
}

describe('CdrBillingCsvImportService upsertFact', () => {
  it('UI-report line items merge without throwing when T is missing and do not stamp', async () => {
    const existing = {
      id: 'line1',
      ehrId: '1:1',
      serialNumber: 'old',
      notes: 'injected-api-owned',
      deactivatedAt: new Date('2026-03-01T00:00:00.000Z'),
    }
    const { manager, save } = makeRepo(existing)
    const service = new CdrBillingCsvImportService({ dataSource: {} as never }) as unknown as {
      upsertFact: UpsertFactFn
    }

    await service.upsertFact(
      manager,
      CdrLineItem,
      1,
      1,
      {
        ehrId: '1:1',
        serialNumber: 'new-sn',
        description: 'from-ui',
        notes: null,
        deactivatedAt: null,
      },
      'cap1',
    )

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        serialNumber: 'new-sn',
        description: 'from-ui',
        notes: 'injected-api-owned',
        deactivatedAt: null,
      }),
    )
    const saved = save.mock.calls[0]![0] as Record<string, unknown>
    expect(saved.csvSourceUpdatedAt).toBeUndefined()
    expect(saved.sharedFieldsSourceUpdatedAt).toBeUndefined()
  })

  it('invoices stay last-writer-wins', async () => {
    const existing = { id: 'inv1', ehrId: '9', clinicName: 'old' }
    const { manager, save } = makeRepo(existing)
    const service = new CdrBillingCsvImportService({ dataSource: {} as never }) as unknown as {
      upsertFact: UpsertFactFn
    }

    await service.upsertFact(
      manager,
      CdrInvoice,
      1,
      1,
      { ehrId: '9', clinicName: 'new' },
      'cap1',
    )

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ clinicName: 'new', deactivatedAt: null }),
    )
  })
})

function billingCsvLine(values: Partial<Record<string, string>>): string {
  return SUNO_LINE_ITEMS_CSV_COLUMNS.map((col) => values[col] ?? '').join(',')
}

describe('CdrBillingCsvImportService importInvoiceGroup', () => {
  it('identical-hash re-import still merges and undeletes a sweep-deactivated line', async () => {
    const parsed = parseSunoLineItemsCsv(
      [
        SUNO_LINE_ITEMS_CSV_COLUMNS.join(','),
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
      ].join('\n'),
    )
    const invoice = parsed.invoices[0]!
    const lineEhrId = lineEhrIdForCsvLine(invoice.id, invoice.lines[0]!)

    const lineSave = vi.fn(async (row: object) => ({ id: 'line1', ...row }))
    const invoiceSave = vi.fn(async (row: object) => ({ id: 'inv1', ...row }))
    const existingLine = {
      id: 'line1',
      ehrId: lineEhrId,
      invoiceId: 'inv1',
      deactivatedAt: new Date('2026-03-01T00:00:00.000Z'),
      serialNumber: 'SN-KEEP',
    }

    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap-replay',
      wasNew: false,
    })

    const dataSource = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<void>) => {
        const manager = {
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'CdrPatient' || entity === CdrPatient) {
              return { findOne: vi.fn(async () => ({ id: 99, ehrId: '501' })) }
            }
            if (entity.name === 'CdrInvoice' || entity === CdrInvoice) {
              return {
                findOne: vi.fn(async () => ({ id: 'inv1', ehrId: '9001' })),
                create: vi.fn((row: object) => row),
                save: invoiceSave,
              }
            }
            if (entity.name === 'CdrLineItem' || entity === CdrLineItem) {
              return {
                findOne: vi.fn(async () => existingLine),
                find: vi.fn(async () => []),
                create: vi.fn((row: object) => row),
                save: lineSave,
              }
            }
            return { findOne: vi.fn(), find: vi.fn(async () => []), create: vi.fn(), save: vi.fn() }
          },
        }
        await fn(manager)
      }),
    }

    const service = new CdrBillingCsvImportService({ dataSource: dataSource as never }) as unknown as {
      importInvoiceGroup: (
        org: Org,
        run: CdrIngestionRun,
        invoice: (typeof parsed.invoices)[number],
        counts: { invoice: { seen: number; written: number; skipped: number }; line_item: { seen: number; written: number; skipped: number } },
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
      { updateOnly: false },
    )

    expect(lineSave).toHaveBeenCalledWith(expect.objectContaining({ deactivatedAt: null }))
    expect(counts.line_item.written).toBe(0)
  })
})
