import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { CdrBillingCsvImportService } from '../CdrBillingCsvImportService'
import type * as OrgIngestLeaseModule from '../orgIngestLease'

vi.mock('../orgIngestLease', async (importOriginal) => {
  const actual = await importOriginal<typeof OrgIngestLeaseModule>()
  return {
    ...actual,
    launchAttendedIngestWork: vi.fn(
      async (opts: {
        createRun: () => Promise<unknown>
        work: (
          run: unknown,
          _lease?: { throwIfAborted: () => void },
        ) => Promise<void>
        awaitCompletion: boolean
        onUnhandledError: (err: unknown) => void
      }) => {
        const run = await opts.createRun()
        const stubLease = { throwIfAborted: () => {} }
        const tracked = opts.work(run, stubLease)
        if (opts.awaitCompletion) await tracked
        else void tracked.catch(opts.onUnhandledError)
        return run
      },
    ),
  }
})
import { SUNO_LINE_ITEMS_CSV_COLUMNS } from '../../../cdr/adapters/suno/sunoLineItemsCsvParser'

function csvLine(values: Partial<Record<string, string>>): string {
  return SUNO_LINE_ITEMS_CSV_COLUMNS.map((col) => values[col] ?? '').join(',')
}

const HEADER = SUNO_LINE_ITEMS_CSV_COLUMNS.join(',')

const SAMPLE_CSV = [
  HEADER,
  csvLine({
    'Invoice No.': '9001',
    'Service Date': '05/11/2026',
    Status: 'Completed',
    Clinic: 'Main',
    'Patient ID': '501',
    Item: 'Service A',
    Type: 'Service',
    'Unit Price': '$100.00',
    'Unit Discount': '$0.00',
    Quantity: '1',
    'Line Total Before Discount': '$100.00',
    'Discount Amount (Total)': '$0.00',
    'Line Total Before Tax': '$100.00',
    Taxable: 'False',
    'Tax Rate (%)': '0%',
    'Taxable Amount': '$0.00',
    'Line Tax': '$0.00',
    'Line Total': '$100.00',
    Cost: '$0.00',
    'Line Amount Paid': '0.00',
    'Line Amount Adjusted': '0.00',
    'Line Returned Amount': '$0.00',
    'Delivered At': '05/11/2026',
  }),
].join('\n')

describe('CdrBillingCsvImportService', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns runSlug and processes import in background', async () => {
    const runSlug = 'runslug123456789012345678'
    const run = { id: '1', slug: runSlug, orgId: 10, actorUserId: 5 }
    const org = { id: 10, ehrSystem: 1 }

    const runRepo = {
      create: vi.fn(() => run),
      save: vi.fn(async (r: unknown) => r),
      update: vi.fn(),
      // No `running` row for the org: the per-org ingest mutex lets the import start.
      findOne: vi.fn(async () => null),
    }
    const orgRepo = { findOneByOrFail: vi.fn(async () => org) }

    const transaction = vi.fn(async (fn: (m: unknown) => Promise<void>) => {
      const patientRepo = {
        findOne: vi.fn(async () => ({ id: 99, ehrId: '501' })),
      }
      const manager = {
        getRepository: (entity: { name?: string }) => {
          if (entity.name === 'CdrPatient') return patientRepo
          return {
            findOne: vi.fn(async () => null),
            find: vi.fn(async () => []),
            create: vi.fn((row: object) => row),
            save: vi.fn(async (row: { id?: string }) => ({ ...row, id: row.id ?? '10' })),
            query: vi.fn(async () => ({ affectedRows: 1, insertId: 100 })),
          }
        },
        query: vi.fn(async () => ({ affectedRows: 1, insertId: 100 })),
      }
      await fn(manager)
    })

    const dataSource = {
      getRepository: (entity: unknown) => {
        if ((entity as { name?: string }).name === 'CdrIngestionRun') return runRepo
        if ((entity as { name?: string }).name === 'Org') return orgRepo
        if ((entity as { name?: string }).name === 'OrgEhrConnection') {
          return { findOne: vi.fn(async () => ({ billingIdsRemappedAt: null })) }
        }
        return { update: vi.fn(), count: vi.fn(async () => 0), findOne: vi.fn(async () => null) }
      },
      transaction,
    }

    vi.spyOn(await import('../../cdrAccess.js'), 'assertOrgEligibleForCdrWrite').mockResolvedValue(
      undefined,
    )
    vi.spyOn(await import('../../audit/AuditLogWriter.js'), 'appendAuditEvent').mockResolvedValue(
      undefined,
    )

    const service = new CdrBillingCsvImportService({ dataSource: dataSource as never })
    const result = await service.runBillingCsvImport({
      orgId: 10,
      actorUserId: 5,
      fileName: 'test.csv',
      csvText: SAMPLE_CSV,
    })

    expect(result.runSlug).toBe(runSlug)
    await vi.runAllTimersAsync()
    expect(runRepo.save).toHaveBeenCalled()
  })

  it('throws on invalid CSV before creating a run', async () => {
    const dataSource = {
      getRepository: () => ({
        findOneByOrFail: vi.fn(async () => ({ id: 1, ehrSystem: 1 })),
        findOne: vi.fn(async () => null),
      }),
    }
    vi.spyOn(await import('../../cdrAccess.js'), 'assertOrgEligibleForCdrWrite').mockResolvedValue(
      undefined,
    )

    const service = new CdrBillingCsvImportService({ dataSource: dataSource as never })
    await expect(
      service.runBillingCsvImport({
        orgId: 1,
        actorUserId: null,
        fileName: 'bad.csv',
        csvText: 'not,a,valid,csv',
      }),
    ).rejects.toThrow(/Expected 42 columns/)
  })
})
