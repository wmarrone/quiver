import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { countableInvoiceSql } from '@quiver/definitions'
import { FINANCIAL_LEDGER_KINDS } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { buildFinancialLocationMeta, type FinancialCatalog } from '../financialCatalog'
import { deliveredUnverifiedBranchSql } from '@quiver/definitions'
import { locationInstantWindowOr } from '../financialLocationPredicates'
import { listFinancialLedger, listInvoicedLedger } from '../financialLedgers'
import { FinancialMonthToDateService } from '../financialMonthToDateService'
import { isInWindow } from '../locationMonthWindow'

const asOf = new Date('2026-09-16T18:30:00.000Z')

function chicagoCatalog(): FinancialCatalog {
  const loc = buildFinancialLocationMeta(
    11,
    'waterloo',
    'Waterloo',
    false,
    10,
    null,
    'America/Chicago',
    asOf,
  )
  return {
    orgIds: [10],
    locationIds: [11],
    locations: [loc],
    windowById: new Map([[11, loc.window]]),
    union: { startInclusive: loc.window.startInclusive, endExclusive: loc.window.endExclusive },
  }
}

describe('financial calendar-date windows (requirement)', () => {
  const catalog = chicagoCatalog()
  const loc = catalog.locations[0]!
  const sep1 = new Date('2026-09-01T00:00:00.000Z')
  const sep16 = new Date('2026-09-16T00:00:00.000Z')
  const sep17 = new Date('2026-09-17T00:00:00.000Z')
  const sep24 = new Date('2026-09-24T00:00:00.000Z')
  const visitStillAugust = new Date('2026-09-01T04:30:00.000Z')

  it('Chicago mid-September puts Sep 1 and Sep 16 date stamps in MTD, later days in upcoming', () => {
    expect(isInWindow(sep1, loc.civilThroughAsOf)).toBe(true)
    expect(isInWindow(sep16, loc.civilThroughAsOf)).toBe(true)
    expect(isInWindow(sep17, loc.civilThroughAsOf)).toBe(false)
    expect(isInWindow(sep24, loc.civilThroughAsOf)).toBe(false)
    expect(isInWindow(sep17, loc.civilUpcoming)).toBe(true)
    expect(isInWindow(sep24, loc.civilUpcoming)).toBe(true)
    expect(isInWindow(sep16, loc.civilUpcoming)).toBe(false)
  })

  it('the same Sep 1 date stamp is still August on the visit instant window', () => {
    expect(isInWindow(sep1, loc.window)).toBe(false)
    expect(isInWindow(visitStillAugust, loc.window)).toBe(false)
  })

  it('related this-month payments on a Sep 1 invoice use the calendar-date through-as-of window', () => {
    const pred = locationInstantWindowOr(
      'COALESCE(payment.location_id, invoice.location_id, 0)',
      'payment.paidAt',
      catalog,
      'ledRelPay',
      'civilThroughAsOf',
    )
    expect(pred.params.ledRelPayStart0).toEqual(loc.civilThroughAsOf.startInclusive)
    expect(pred.params.ledRelPayEnd0).toEqual(loc.civilThroughAsOf.endExclusive)
    expect(isInWindow(sep1, loc.civilThroughAsOf)).toBe(true)
  })

  it('unverified delivery uses the calendar-date window so an included row has a passed service day', () => {
    const window = locationInstantWindowOr(
      'invoice.location_id',
      'invoice.issued_at',
      catalog,
      'delUnv',
      'civilThroughAsOf',
    )
    expect(deliveredUnverifiedBranchSql()).toContain('invoice.visit_id IS NULL')
    expect(window.sql).toContain('invoice.issued_at')
    expect(isInWindow(sep1, loc.civilThroughAsOf)).toBe(true)
  })

  it('KPI, ledger, children, and worklist callers pass the calendar-date selector instead of defaulting to loc.window', () => {
    const mtd = readFileSync(join(__dirname, '../financialMonthToDateService.ts'), 'utf8')
    expect(mtd).toMatch(/locationInstantWindowOr\([\s\S]*?'inv'[\s\S]*?'civilThroughAsOf'/)
    expect(mtd).toMatch(/locationInstantWindowOr\([\s\S]*?'col'[\s\S]*?'civilThroughAsOf'/)
    expect(mtd).toContain('queryCollectedFamilyCents')
    const collected = readFileSync(
      join(__dirname, '../../metrics/collectedByLocationInstant.ts'),
      'utf8',
    )
    expect(collected).toContain('billingInboundCentsSql')
    expect(collected).toContain('billingRefundOutflowCentsSql')
    expect(collected).toContain('collectedFamilyScanInvoiceWhere')
    const scope = readFileSync(join(__dirname, '../../metrics/invoiceScope.ts'), 'utf8')
    expect(scope).toContain("status = 'draft'")
    expect(scope).toContain("status !== 'draft'")
    expect(mtd).toMatch(/locationInstantWindowOr\([\s\S]*?'adj'[\s\S]*?'civilThroughAsOf'/)
    const delivered = readFileSync(join(__dirname, '../../metrics/deliveredQuery.ts'), 'utf8')
    expect(delivered).toMatch(/locationInstantWindowOr\([\s\S]*?'civilThroughAsOf'/)
    expect(delivered).toContain('line.delivered_at')
    expect(delivered).toContain('invoice.issued_at')
    expect(mtd).toContain(
      "locationInstantWindowOr(locSql, 'visit.scheduledAt', catalog, 'oppFcst')",
    )
    expect(mtd).toMatch(/locationInstantWindowOr\([\s\S]*?'ledUpFcst'[\s\S]*?'civilUpcoming'/)
    expect(mtd).toContain('upcomingInvoiced: []')

    const ledgers = readFileSync(join(__dirname, '../financialLedgers.ts'), 'utf8')
    expect(ledgers).toContain("case 'upcoming-invoiced':")
    expect(ledgers).toContain("case 'draft-payments':")
    expect(ledgers).toContain("case 'refunds':")
    expect(ledgers).toContain("'ledDraft'")
    expect(ledgers).toContain("'ledRef'")
    expect(ledgers).toContain("'ledDraftCh'")
    expect(ledgers).toContain("'ledRefCh'")
    expect(ledgers).toContain('const _exhaustive: never = page.kind')
    expect(ledgers).toMatch(/prefix: 'ledInv'[\s\S]*childKind: 'invoiced'/)
    expect(ledgers).toMatch(/prefix: 'ledUp'[\s\S]*childKind: 'upcoming-invoiced'/)
    expect(ledgers).toContain("'ledInvCh'")
    expect(ledgers).toContain("'ledUpCh'")
    expect(ledgers).toContain("deliveredLedgerSql(catalog, 'ledDelCh')")
    expect(ledgers).toContain("deliveredLedgerSql(catalog, 'ledDel')")
    expect(ledgers).toContain("'ledRelPay'")
    expect(ledgers).toContain("'ledRelAdj'")
    expect(ledgers).toMatch(/kind === 'upcoming-invoiced' \? 'civilUpcoming' : 'civilThroughAsOf'/)
    expect(ledgers).toMatch(
      /case 'upcoming-invoiced':\s+return listIssuedAtLedger\([\s\S]*?windowKind: 'civilUpcoming'/,
    )

    const worklists = readFileSync(join(__dirname, '../financialWorklists.ts'), 'utf8')
    expect(worklists).toMatch(/'undeliv'[\s\S]*'civilThroughAsOf'/)
    expect(worklists).toMatch(/'serial'[\s\S]*'civilThroughAsOf'/)

    const opp = readFileSync(join(__dirname, '../financialOpportunityVisits.ts'), 'utf8')
    expect(opp).toContain(
      "locationInstantWindowOr(locSql, 'visit.scheduledAt', catalog, 'oppList')",
    )

    for (const kind of FINANCIAL_LEDGER_KINDS) {
      expect(ledgers).toContain(`case '${kind}':`)
    }
  })

  it('invoiced KPI query ANDs calendar-date through-as-of so Sep 1 is in and Sep 24 is out', async () => {
    const captured = captureAndWhere()
    const service = new FinancialMonthToDateService(captured.ds)
    await (
      service as unknown as {
        queryLocationDayCents: (catalog: FinancialCatalog, kind: 'invoiced') => Promise<unknown>
      }
    ).queryLocationDayCents(catalog, 'invoiced')
    const bounds = civilBounds(captured.params, 'inv')
    expect(captured.sqls.some((sql) => sql.includes(bounds.windowSqlFragment))).toBe(true)
    expect(isInWindow(sep1, bounds.window)).toBe(true)
    expect(isInWindow(sep16, bounds.window)).toBe(true)
    expect(isInWindow(sep24, bounds.window)).toBe(false)
    expect(bounds.start.toISOString()).toBe('2026-09-01T00:00:00.000Z')
    expect(bounds.end.toISOString()).toBe('2026-09-17T00:00:00.000Z')
  })

  it('invoiced ledger query ANDs the same calendar-date window; upcoming is the reverse and not collected', async () => {
    const invoiced = captureAndWhere()
    await listInvoicedLedger(
      invoiced.ds,
      catalog,
      'https://app.suno.tech',
      {
        kind: 'invoiced',
        page: 1,
        pageSize: 25,
        order: 'DESC',
      },
      'practice',
    )
    const invoicedBounds = civilBounds(invoiced.params, 'ledInv')
    expect(invoiced.sqls.some((sql) => sql.includes('invoice.issuedAt >= :ledInvStart0'))).toBe(
      true,
    )
    expect(isInWindow(sep1, invoicedBounds.window)).toBe(true)
    expect(isInWindow(sep24, invoicedBounds.window)).toBe(false)

    const upcoming = captureAndWhere()
    await listFinancialLedger(
      upcoming.ds,
      catalog,
      'https://app.suno.tech',
      { kind: 'upcoming-invoiced', page: 1, pageSize: 25, order: 'DESC' },
      asOf,
      'practice',
    )
    const upcomingBounds = civilBounds(upcoming.params, 'ledUp')
    expect(upcoming.sqls.some((sql) => sql.includes('invoice.issuedAt >= :ledUpStart0'))).toBe(true)
    expect(upcoming.sqls.join('\n')).not.toMatch(/payment\.paidAt|payment\.paid_at/)
    expect(isInWindow(sep24, upcomingBounds.window)).toBe(true)
    expect(isInWindow(sep1, upcomingBounds.window)).toBe(false)
  })

  it('collected family KPI query ANDs the calendar-date paid_at window and selects draft/refund CASE sums', async () => {
    const captured = captureAndWhere()
    const service = new FinancialMonthToDateService(captured.ds)
    await (
      service as unknown as {
        queryCollectedFamilyCents: (catalog: FinancialCatalog) => Promise<unknown>
      }
    ).queryCollectedFamilyCents(catalog)
    const bounds = civilBounds(captured.params, 'col')
    expect(captured.sqls.some((sql) => sql.includes(bounds.windowSqlFragment))).toBe(true)
    expect(
      captured.sqls.some(
        (sql) =>
          sql.includes("invoice.status = 'draft'") &&
          sql.includes("IN ('payment', 'credit_payment')") &&
          !sql.includes("= 'refund'"),
      ),
    ).toBe(true)
    expect(
      captured.sqls.some(
        (sql) =>
          sql.includes(countableInvoiceSql('invoice')) &&
          sql.includes("WHEN payment.transaction_type = 'refund' THEN ABS("),
      ),
    ).toBe(true)
    expect(captured.sqls.join('\n')).toContain("NOT IN ('canceled')")
    expect(captured.params.draftStatus).toBeUndefined()
    expect(isInWindow(sep1, bounds.window)).toBe(true)
    expect(isInWindow(sep16, bounds.window)).toBe(true)
    expect(isInWindow(sep24, bounds.window)).toBe(false)
    expect(bounds.start.toISOString()).toBe('2026-09-01T00:00:00.000Z')
    expect(bounds.end.toISOString()).toBe('2026-09-17T00:00:00.000Z')
  })

  it('draft-payments and refunds ledgers AND the calendar-date paid_at window', async () => {
    const draft = captureAndWhere()
    await listFinancialLedger(
      draft.ds,
      catalog,
      'https://app.suno.tech',
      { kind: 'draft-payments', page: 1, pageSize: 25, order: 'DESC' },
      asOf,
      'practice',
    )
    const draftBounds = civilBounds(draft.params, 'ledDraft')
    expect(draft.sqls.some((sql) => sql.includes('payment.paidAt >= :ledDraftStart0'))).toBe(true)
    expect(isInWindow(sep1, draftBounds.window)).toBe(true)
    expect(isInWindow(sep24, draftBounds.window)).toBe(false)

    const refunds = captureAndWhere()
    await listFinancialLedger(
      refunds.ds,
      catalog,
      'https://app.suno.tech',
      { kind: 'refunds', page: 1, pageSize: 25, order: 'DESC' },
      asOf,
      'practice',
    )
    const refundBounds = civilBounds(refunds.params, 'ledRef')
    expect(refunds.sqls.some((sql) => sql.includes('payment.paidAt >= :ledRefStart0'))).toBe(true)
    expect(isInWindow(sep1, refundBounds.window)).toBe(true)
    expect(isInWindow(sep24, refundBounds.window)).toBe(false)
  })
})

function captureAndWhere(): {
  ds: DataSource
  sqls: string[]
  params: Record<string, Date | number | string | readonly string[]>
} {
  const sqls: string[] = []
  const params: Record<string, Date | number | string | readonly string[]> = {}
  const qb: Record<string, unknown> = {}
  const chain = () => qb
  qb.innerJoin = vi.fn(chain)
  qb.leftJoin = vi.fn(chain)
  qb.select = vi.fn((sql: string) => {
    sqls.push(sql)
    return qb
  })
  qb.addSelect = vi.fn((sql: string) => {
    sqls.push(sql)
    return qb
  })
  qb.where = vi.fn((sql: string, extra?: Record<string, Date | number>) => {
    sqls.push(sql)
    Object.assign(params, extra)
    return qb
  })
  qb.andWhere = vi.fn((sql: string, extra?: Record<string, Date | number>) => {
    sqls.push(sql)
    Object.assign(params, extra)
    return qb
  })
  qb.setParameters = vi.fn((extra: Record<string, Date | number>) => {
    Object.assign(params, extra)
    return qb
  })
  qb.groupBy = vi.fn(chain)
  qb.addGroupBy = vi.fn(chain)
  qb.orderBy = vi.fn(chain)
  qb.addOrderBy = vi.fn(chain)
  qb.skip = vi.fn(chain)
  qb.take = vi.fn(chain)
  qb.getRawMany = vi.fn(async () => [])
  qb.getRawOne = vi.fn(async () => ({ cnt: 0 }))
  return {
    ds: {
      getRepository: () => ({
        createQueryBuilder: () => qb,
      }),
    } as unknown as DataSource,
    sqls,
    params,
  }
}

function civilBounds(
  params: Record<string, Date | number | string | readonly string[]>,
  prefix: string,
) {
  const start = params[`${prefix}Start0`]
  const end = params[`${prefix}End0`]
  if (!(start instanceof Date) || !(end instanceof Date)) {
    throw new Error(`missing ${prefix} calendar-date window params`)
  }
  return {
    start,
    end,
    window: {
      locationId: 11,
      timeZone: 'America/Chicago',
      year: 2026,
      month: 9,
      startInclusive: start,
      endExclusive: end,
    },
    windowSqlFragment: `${prefix}Start0`,
  }
}
