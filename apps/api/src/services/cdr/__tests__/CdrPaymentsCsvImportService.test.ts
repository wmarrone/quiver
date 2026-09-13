import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { SUNO_PAYMENTS_CSV_COLUMNS } from '../../../cdr/adapters/suno/sunoPaymentsCsvParser'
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
import { CdrPaymentsCsvImportService } from '../CdrPaymentsCsvImportService'

function csvLine(
  values: Partial<Record<(typeof SUNO_PAYMENTS_CSV_COLUMNS)[number], string>>,
): string {
  return SUNO_PAYMENTS_CSV_COLUMNS.map((col) => values[col] ?? '').join(',')
}

const HEADER = SUNO_PAYMENTS_CSV_COLUMNS.join(',')

const SAMPLE_CSV = [
  HEADER,
  csvLine({
    'Invoice Number': '9001',
    Date: '05/11/2026',
    Clinic: 'Main',
    Staff: 'Dr Smith',
    'Patient ID': '501',
    'Patient First Name': 'Jane',
    'Patient Last Name': 'Doe',
    'Payer Type': 'Patient',
    'Payment Method': 'Cash',
    'Charge ID': 'ch_pay_1',
    'Product Type': 'Service',
    'Product Subtype': 'Other',
    Description: 'Service A',
    'Transaction Type': 'Payment',
    Amount: '$100.00',
    'Sale Taxable Total': '$0.00',
    'Sale Non-Taxable Total': '$100.00',
    'Sale Total Tax': '$0.00',
    'Sale Total': '$100.00',
    'Sale Returns Total': '$0.00',
    'Sale Unpaid Total Tax Remaining': '$0.00',
  }),
].join('\n')

describe('CdrPaymentsCsvImportService', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function buildService(options?: {
    patient?: { id: string; ehrId: string } | null
    invoice?: { id: string; ehrId: string } | null
    lineItems?: Array<{
      id: string
      typeCode: string | null
      subtypeCode: string | null
      description: string | null
    }>
    existingPayment?: { id: string; ehrId: string } | null
  }) {
    const defaultPatient = { id: '99', ehrId: '501' }
    const resolvePatient = () =>
      options != null && 'patient' in options ? options.patient : defaultPatient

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
        findOne: vi.fn(async () => resolvePatient()),
      }
      const invoiceRepo = {
        findOne: vi.fn(async () => options?.invoice ?? { id: 'inv1', ehrId: '9001' }),
      }
      const lineItemRepo = {
        find: vi.fn(async () => options?.lineItems ?? []),
      }
      const paymentRepo = {
        findOne: vi.fn(async () => options?.existingPayment ?? null),
        create: vi.fn((row: object) => row),
        save: vi.fn(async (row: { id?: string }) => ({ ...row, id: row.id ?? 'pay1' })),
      }

      const manager = {
        getRepository: (entity: { name?: string }) => {
          if (entity.name === 'CdrPatient') return patientRepo
          if (entity.name === 'CdrInvoice') return invoiceRepo
          if (entity.name === 'CdrLineItem') return lineItemRepo
          if (entity.name === 'CdrPayment') return paymentRepo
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
      manager: {
        getRepository: () => ({
          find: vi.fn(async () => []),
        }),
      },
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

    return { dataSource, runRepo, runSlug, paymentRepo: null as never }
  }

  it('returns runSlug and processes import in background', async () => {
    const { dataSource, runRepo, runSlug } = buildService()

    vi.spyOn(await import('../../cdrAccess.js'), 'assertOrgEligibleForCdrWrite').mockResolvedValue(
      undefined,
    )
    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap1',
      wasNew: true,
    })
    vi.spyOn(await import('../../audit/AuditLogWriter.js'), 'appendAuditEvent').mockResolvedValue(
      undefined,
    )
    vi.spyOn(
      await import('../../../cdr/adapters/suno/sunoBillingCsvReferenceResolve.js'),
      'buildBillingCsvReferenceCache',
    ).mockResolvedValue({
      locationByName: new Map(),
      staffByName: new Map(),
    })

    const service = new CdrPaymentsCsvImportService({ dataSource: dataSource as never })
    const result = await service.runPaymentsCsvImport({
      orgId: 10,
      actorUserId: 5,
      fileName: 'payments.csv',
      csvText: SAMPLE_CSV,
    })

    expect(result.runSlug).toBe(runSlug)
    await vi.runAllTimersAsync()
    expect(runRepo.save).toHaveBeenCalled()
    expect(runRepo.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({
        status: 'succeeded',
        recordsSeen: 1,
      }),
    )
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

    const service = new CdrPaymentsCsvImportService({ dataSource: dataSource as never })
    await expect(
      service.runPaymentsCsvImport({
        orgId: 1,
        actorUserId: null,
        fileName: 'bad.csv',
        csvText: 'not,a,valid,csv',
      }),
    ).rejects.toThrow(/Expected 29 columns/)
  })

  it('skips rows when patient is missing', async () => {
    const { dataSource, runRepo } = buildService({ patient: null })

    vi.spyOn(await import('../../cdrAccess.js'), 'assertOrgEligibleForCdrWrite').mockResolvedValue(
      undefined,
    )
    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap1',
      wasNew: true,
    })
    vi.spyOn(await import('../../audit/AuditLogWriter.js'), 'appendAuditEvent').mockResolvedValue(
      undefined,
    )
    vi.spyOn(
      await import('../../../cdr/adapters/suno/sunoBillingCsvReferenceResolve.js'),
      'buildBillingCsvReferenceCache',
    ).mockResolvedValue({
      locationByName: new Map(),
      staffByName: new Map(),
    })

    const service = new CdrPaymentsCsvImportService({ dataSource: dataSource as never })
    await service.runPaymentsCsvImport({
      orgId: 10,
      actorUserId: 5,
      fileName: 'payments.csv',
      csvText: SAMPLE_CSV,
    })
    await vi.runAllTimersAsync()

    expect(runRepo.update).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({
        recordsSkipped: 1,
        errorsSummary: expect.objectContaining({
          records_skipped_by_kind: { payment: 1 },
          records_written_by_kind: { payment: 0 },
        }),
      }),
    )
  })

  it('links invoice and unique line item when present', async () => {
    let savedPayment: Record<string, unknown> | null = null
    const { dataSource } = buildService({
      lineItems: [
        { id: 'line1', typeCode: 'SVC', subtypeCode: 'OTHR', description: 'Service A' },
        { id: 'line2', typeCode: 'ACC', subtypeCode: 'OTHR', description: 'Other item' },
      ],
    })

    vi.spyOn(await import('../../cdrAccess.js'), 'assertOrgEligibleForCdrWrite').mockResolvedValue(
      undefined,
    )
    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap1',
      wasNew: true,
    })
    vi.spyOn(await import('../../audit/AuditLogWriter.js'), 'appendAuditEvent').mockResolvedValue(
      undefined,
    )
    vi.spyOn(
      await import('../../../cdr/adapters/suno/sunoBillingCsvReferenceResolve.js'),
      'buildBillingCsvReferenceCache',
    ).mockResolvedValue({
      locationByName: new Map(),
      staffByName: new Map(),
    })

    const origTransaction = dataSource.transaction
    dataSource.transaction = vi.fn(async (fn: (m: unknown) => Promise<void>) => {
      await origTransaction(fn)
    })

    const origGetRepo = dataSource.getRepository
    dataSource.getRepository = ((entity: unknown) => {
      const repo = origGetRepo(entity)
      if ((entity as { name?: string }).name === 'CdrIngestionRun') return repo
      return repo
    }) as typeof dataSource.getRepository

    const service = new CdrPaymentsCsvImportService({ dataSource: dataSource as never })

    const transactionSpy = dataSource.transaction as ReturnType<typeof vi.fn>
    transactionSpy.mockImplementation(async (fn: (m: unknown) => Promise<void>) => {
      const patientRepo = {
        findOne: vi.fn(async () => ({ id: '99', ehrId: '501' })),
      }
      const invoiceRepo = {
        findOne: vi.fn(async () => ({ id: 'inv1', ehrId: '9001' })),
      }
      const lineItemRepo = {
        find: vi.fn(async () => [
          { id: 'line1', typeCode: 'SVC', subtypeCode: 'OTHR', description: 'Service A' },
          { id: 'line2', typeCode: 'ACC', subtypeCode: 'OTHR', description: 'Other item' },
        ]),
      }
      const paymentRepo = {
        findOne: vi.fn(async () => null),
        create: vi.fn((row: object) => row),
        save: vi.fn(async (row: Record<string, unknown>) => {
          savedPayment = row
          return { ...row, id: 'pay1' }
        }),
      }
      const manager = {
        getRepository: (entity: { name?: string }) => {
          if (entity.name === 'CdrPatient') return patientRepo
          if (entity.name === 'CdrInvoice') return invoiceRepo
          if (entity.name === 'CdrLineItem') return lineItemRepo
          if (entity.name === 'CdrPayment') return paymentRepo
          return {
            findOne: vi.fn(async () => null),
            find: vi.fn(async () => []),
            create: vi.fn((row: object) => row),
            save: vi.fn(async (row: object) => row),
            query: vi.fn(async () => ({ affectedRows: 1, insertId: 100 })),
          }
        },
        query: vi.fn(async () => ({ affectedRows: 1, insertId: 100 })),
      }
      await fn(manager)
    })

    await service.runPaymentsCsvImport({
      orgId: 10,
      actorUserId: 5,
      fileName: 'payments.csv',
      csvText: SAMPLE_CSV,
    })
    await vi.runAllTimersAsync()

    expect(savedPayment).not.toBeNull()
    expect(savedPayment!.invoiceId).toBe('inv1')
    expect(savedPayment!.lineItemId).toBe('line1')
  })

  it('upserts existing payment on re-upload', async () => {
    const existing = {
      id: 'pay-existing',
      ehrId: 'ch_pay_1',
      orgId: 10,
      ehrSystem: 1,
      amountCents: '5000',
    }
    let savedPayment: Record<string, unknown> | null = null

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

    const dataSource = {
      manager: { getRepository: () => ({ find: vi.fn(async () => []) }) },
      getRepository: (entity: unknown) => {
        if ((entity as { name?: string }).name === 'CdrIngestionRun') return runRepo
        if ((entity as { name?: string }).name === 'Org') {
          return { findOneByOrFail: vi.fn(async () => org) }
        }
        if ((entity as { name?: string }).name === 'OrgEhrConnection') {
          return { findOne: vi.fn(async () => ({ billingIdsRemappedAt: null })) }
        }
        return { update: vi.fn(), count: vi.fn(async () => 0), findOne: vi.fn(async () => null) }
      },
      transaction: vi.fn(async (fn: (m: unknown) => Promise<void>) => {
        const manager = {
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'CdrPatient') {
              return { findOne: vi.fn(async () => ({ id: '99', ehrId: '501' })) }
            }
            if (entity.name === 'CdrInvoice') {
              return { findOne: vi.fn(async () => null) }
            }
            if (entity.name === 'CdrPayment') {
              return {
                findOne: vi.fn(async () => existing),
                create: vi.fn((row: object) => row),
                save: vi.fn(async (row: Record<string, unknown>) => {
                  savedPayment = row
                  return row
                }),
              }
            }
            return {
              findOne: vi.fn(async () => null),
              find: vi.fn(async () => []),
              create: vi.fn((row: object) => row),
              save: vi.fn(async (row: object) => row),
              query: vi.fn(async () => ({ affectedRows: 1, insertId: 100 })),
            }
          },
          query: vi.fn(async () => ({ affectedRows: 1, insertId: 100 })),
        }
        await fn(manager)
      }),
    }

    vi.spyOn(await import('../../cdrAccess.js'), 'assertOrgEligibleForCdrWrite').mockResolvedValue(
      undefined,
    )
    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap2',
      wasNew: false,
    })
    vi.spyOn(await import('../../audit/AuditLogWriter.js'), 'appendAuditEvent').mockResolvedValue(
      undefined,
    )
    vi.spyOn(
      await import('../../../cdr/adapters/suno/sunoBillingCsvReferenceResolve.js'),
      'buildBillingCsvReferenceCache',
    ).mockResolvedValue({
      locationByName: new Map(),
      staffByName: new Map(),
    })

    const service = new CdrPaymentsCsvImportService({ dataSource: dataSource as never })
    await service.runPaymentsCsvImport({
      orgId: 10,
      actorUserId: 5,
      fileName: 'payments.csv',
      csvText: SAMPLE_CSV,
    })
    await vi.runAllTimersAsync()

    expect(savedPayment).not.toBeNull()
    expect(savedPayment!.id).toBe('pay-existing')
    expect(savedPayment!.amountCents).toBe('10000')
    expect(savedPayment!.sourceCaptureId).toBe('cap2')
  })
})
