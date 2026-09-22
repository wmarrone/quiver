import { FindOperator } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { CdrInboundFile } from '../../../entities/CdrInboundFile'
import { CdrAdjustment } from '../../../entities/CdrAdjustment'
import { CdrInvoice } from '../../../entities/CdrInvoice'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPayment } from '../../../entities/CdrPayment'
import { CdrSourceCapture } from '../../../entities/CdrSourceCapture'
import { Org } from '../../../entities/Org'
import {
  BILLING_REPROCESS_CAPTURE_KINDS,
  BILLING_REPROCESS_FILE_KINDS,
  resetInboundFilesForPractice,
  resolveOrgForBillingReprocess,
  runCdrBillingReprocess,
} from '../billingReprocess'

const appendAudit = vi.fn()

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: (...args: unknown[]) => appendAudit(...args),
}))

function orgRow(overrides: Partial<Org> = {}): Org {
  return {
    id: 72,
    slug: 'arrow-acquired-4204',
    ehrPracticeId: '4204',
    ...overrides,
  } as Org
}

describe('billing reprocess constants', () => {
  it('names every capture kind that can hash-skip a rebuild', () => {
    expect([...BILLING_REPROCESS_CAPTURE_KINDS]).toEqual([
      'invoice_feed',
      'line_item_feed',
      'payment_feed',
      'refund_feed',
      'adjustment_feed',
      'hearing_aid_feed',
      'line_item',
      'invoice',
      'payment',
    ])
    expect(BILLING_REPROCESS_CAPTURE_KINDS).not.toContain('patient_feed')
    expect(BILLING_REPROCESS_CAPTURE_KINDS).not.toContain('visit_feed')
    expect(BILLING_REPROCESS_CAPTURE_KINDS).not.toContain('patient')
    expect(BILLING_REPROCESS_CAPTURE_KINDS).not.toContain('visit')
    expect(BILLING_REPROCESS_CAPTURE_KINDS).not.toContain('patient_device')
    expect(BILLING_REPROCESS_FILE_KINDS).toEqual([
      'sale',
      'line_item',
      'payment',
      'refund',
      'adjustment',
      'hearing_aid',
    ])
  })
})

describe('resolveOrgForBillingReprocess', () => {
  it('rejects an org with no ehrPracticeId', async () => {
    const findOne = vi.fn(async () => orgRow({ ehrPracticeId: null }))
    const ds = {
      getRepository: () => ({ findOne }),
    }
    await expect(resolveOrgForBillingReprocess(ds as never, '72')).rejects.toThrow(
      /no ehrPracticeId/,
    )
  })
})

type SeededFile = {
  id: number
  sunoPracticeId: string
  kind: string
  importStatus: string | null
  reprocessRequestedAt: Date | null
}

function kindMatches(fileKind: string, kindWhere: unknown): boolean {
  if (kindWhere instanceof FindOperator) {
    const values = kindWhere.value as string[]
    return values.includes(fileKind)
  }
  if (kindWhere == null) return true
  return fileKind === kindWhere
}

describe('resetInboundFilesForPractice', () => {
  it('resets the target practice and leaves a second seeded practice untouched', async () => {
    const files: SeededFile[] = [
      { id: 1, sunoPracticeId: '4204', kind: 'line_item', importStatus: 'consumed', reprocessRequestedAt: null },
      { id: 2, sunoPracticeId: '1663', kind: 'line_item', importStatus: 'consumed', reprocessRequestedAt: null },
      { id: 3, sunoPracticeId: '4204', kind: 'hearing_aid', importStatus: 'consumed', reprocessRequestedAt: null },
      { id: 4, sunoPracticeId: '1663', kind: 'hearing_aid', importStatus: 'consumed', reprocessRequestedAt: null },
    ]
    const update = vi.fn(async (where: Record<string, unknown>, patch: Partial<SeededFile>) => {
      let affected = 0
      for (const file of files) {
        if (where.sunoPracticeId != null && file.sunoPracticeId !== where.sunoPracticeId) continue
        if (!kindMatches(file.kind, where.kind)) continue
        Object.assign(file, patch)
        affected += 1
      }
      return { affected }
    })
    const manager = {
      getRepository: (entity: unknown) => {
        expect(entity).toBe(CdrInboundFile)
        return { update }
      },
    }
    const affected = await resetInboundFilesForPractice(
      manager as never,
      '4204',
      new Date('2026-09-14T00:00:00.000Z'),
    )
    expect(affected).toBe(2)
    expect(files[0]?.importStatus).toBeNull()
    expect(files[2]?.importStatus).toBeNull()
    expect(files[1]?.importStatus).toBe('consumed')
    expect(files[3]?.importStatus).toBe('consumed')
    expect(files[1]?.reprocessRequestedAt).toBeNull()
    expect(files[3]?.reprocessRequestedAt).toBeNull()
  })
})

describe('runCdrBillingReprocess', () => {
  it('dry-run counts without deleting', async () => {
    appendAudit.mockReset()
    const deleteFn = vi.fn()
    const update = vi.fn()
    const findOne = vi.fn(async () => orgRow())
    const count = vi.fn(async () => 4)
    const ds = {
      getRepository: (entity: unknown) => {
        if (entity === Org) return { findOne }
        if (entity === CdrInboundFile) return { count, update }
        return { count, delete: deleteFn }
      },
      transaction: vi.fn(),
    }
    const result = await runCdrBillingReprocess(ds as never, { orgRaw: '72', dryRun: true })
    expect(result.dryRun).toBe(true)
    expect(result.sunoPracticeId).toBe('4204')
    expect(result.counts.invoices).toBe(4)
    expect(deleteFn).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(ds.transaction).not.toHaveBeenCalled()
    expect(appendAudit).not.toHaveBeenCalled()
  })

  it('deletes facts then captures and writes the job audit row', async () => {
    appendAudit.mockReset()
    const deleteFn = vi.fn(async () => ({ affected: 1 }))
    const update = vi.fn(async () => ({ affected: 2 }))
    const findOne = vi.fn(async () => orgRow())
    const count = vi.fn(async () => 1)
    const repos: unknown[] = []
    const manager = {
      getRepository: (entity: unknown) => {
        repos.push(entity)
        return { delete: deleteFn, update }
      },
    }
    const ds = {
      getRepository: (entity: unknown) => {
        if (entity === Org) return { findOne }
        if (entity === CdrInboundFile) return { count, update }
        return { count }
      },
      transaction: async (fn: (m: typeof manager) => Promise<void>) => fn(manager),
    }
    await runCdrBillingReprocess(ds as never, { orgRaw: 'arrow-acquired-4204', dryRun: false })
    expect(repos).toEqual([
      CdrPayment,
      CdrAdjustment,
      CdrLineItem,
      CdrInvoice,
      CdrSourceCapture,
      CdrInboundFile,
    ])
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ sunoPracticeId: '4204' }),
      expect.objectContaining({ importStatus: null }),
    )
    expect(appendAudit).toHaveBeenCalledTimes(1)
    const audit = appendAudit.mock.calls[0]![1] as {
      actorUserId: number | null
      ipAddress: string
      actorOrgId: number
      effectiveOrgId: number
      details: Record<string, unknown>
    }
    expect(audit.actorUserId).toBeNull()
    expect(audit.ipAddress).toBe('0.0.0.0')
    expect(audit.actorOrgId).toBe(72)
    expect(audit.effectiveOrgId).toBe(72)
    expect(audit.details).not.toHaveProperty('patientName')
  })
})
