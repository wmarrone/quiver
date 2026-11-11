import { FindOperator, type DataSource, type FindManyOptions, type ObjectLiteral } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { MarketingGuestOtpAttempt } from '../../../entities/MarketingGuestOtpAttempt'
import { MarketingSupportListDownloadGrant } from '../../../entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListGuestDownload } from '../../../entities/MarketingSupportListGuestDownload'
import { MarketingSupportListGuestDownloadRun } from '../../../entities/MarketingSupportListGuestDownloadRun'
import {
  formatMarketingGrantPurgeCounts,
  isPastMarketingGuestRetention,
  marketingGuestRetentionAnchor,
  purgeMarketingGuestRetention,
} from '../marketingGuestRetention'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date('2026-11-11T12:00:00.000Z')
const EMAIL = 'ada@example.com'
const MEMBER = 'memberslugaaaaaaaaaaaa'

type Row = Record<string, unknown>

function matches(row: Row, where: ObjectLiteral | undefined): boolean {
  if (where == null) return true
  return Object.entries(where).every(([key, expected]) => {
    if (expected instanceof FindOperator && expected.type === 'in') {
      const values = Array.isArray(expected.value) ? expected.value : [expected.value]
      return values.includes(row[key])
    }
    return row[key] === expected
  })
}

type GrantRead = { selected: string[]; sql: string; limit: number | null }
type FindRead = { entity: string; select: unknown }

function entityLabel(entity: unknown): string {
  if (entity === MarketingSupportListDownloadGrant) return 'grant'
  if (entity === MarketingSupportListGuestDownload) return 'download'
  if (entity === MarketingSupportListGuestDownloadRun) return 'per-run'
  if (entity === MarketingGuestOtpAttempt) return 'attempt'
  return 'other'
}

function memoryDb() {
  const tables = new Map<unknown, Row[]>([
    [MarketingSupportListDownloadGrant, []],
    [MarketingSupportListGuestDownload, []],
    [MarketingSupportListGuestDownloadRun, []],
    [MarketingGuestOtpAttempt, []],
  ])
  const deleted: string[] = []
  const grantReads: GrantRead[] = []
  const finds: FindRead[] = []
  const repo = (entity: unknown) => {
    const rows = tables.get(entity)
    if (rows == null) throw new Error(`Unexpected repository ${String(entity)}`)
    return {
      find: async (options?: FindManyOptions<ObjectLiteral>) => {
        finds.push({ entity: entityLabel(entity), select: options?.select ?? null })
        const matched = rows.filter((row) =>
          matches(row, options?.where as ObjectLiteral | undefined),
        )
        const select = options?.select as { id?: boolean } | undefined
        if (select != null && select.id === true && Object.keys(select).length === 1) {
          return matched.map((row) => ({ id: row.id }))
        }
        return matched
      },
      delete: async (where: ObjectLiteral) => {
        deleted.push(
          entity === MarketingSupportListGuestDownloadRun
            ? 'per-run'
            : entity === MarketingSupportListGuestDownload
              ? 'download'
              : 'code-attempt',
        )
        const doomed = rows.filter((row) => matches(row, where))
        for (const row of doomed) {
          const index = rows.indexOf(row)
          if (index >= 0) rows.splice(index, 1)
        }
      },
      createQueryBuilder: (alias?: string) => {
        if (entity !== MarketingSupportListDownloadGrant) {
          throw new Error(`Unexpected query builder ${entityLabel(entity)}`)
        }
        return dueGrantQuery(rows, alias ?? 'g', tables, grantReads)
      },
    }
  }
  const dataSource = {
    getRepository: repo,
    transaction: async (fn: (manager: { getRepository: typeof repo }) => Promise<unknown>) =>
      fn({ getRepository: repo }),
  } as unknown as DataSource
  return { dataSource, tables, deleted, grantReads, finds }
}

function dueGrantQuery(
  grants: Row[],
  alias: string,
  tables: Map<unknown, Row[]>,
  grantReads: GrantRead[],
) {
  const clauses: string[] = []
  const selected: string[] = []
  let limit: number | null = null
  let cutoff: Date | null = null
  const qb = {
    select(column: string, columnAlias?: string) {
      selected.push(columnAlias ?? column)
      return qb
    },
    where(sql: string, params?: { cutoff?: Date }) {
      clauses.push(sql)
      if (params?.cutoff instanceof Date) cutoff = params.cutoff
      return qb
    },
    andWhere(sql: string) {
      clauses.push(sql)
      return qb
    },
    orderBy() {
      return qb
    },
    limit(n: number) {
      limit = n
      return qb
    },
    async getRawMany() {
      const sql = clauses.join('\n')
      grantReads.push({ selected: [...selected], sql, limit })
      if (alias !== 'g' || cutoff == null) return []
      if (!sql.includes('revoked_at') || !sql.includes('expires_at')) return []
      if (!sql.includes('marketing_support_list_guest_download')) return []
      if (!sql.includes('marketing_guest_otp_attempt')) return []
      if (selected.length !== 1 || selected[0] !== 'id') return []
      const downloads = tables.get(MarketingSupportListGuestDownload) ?? []
      const attempts = tables.get(MarketingGuestOtpAttempt) ?? []
      const due = grants
        .filter((row) => {
          const anchor = marketingGuestRetentionAnchor({
            revokedAt: row.revokedAt instanceof Date ? row.revokedAt : null,
            expiresAt: row.expiresAt as Date,
          })
          const hasChild =
            downloads.some((item) => item.grantId === row.id) ||
            attempts.some((item) => item.grantId === row.id)
          return hasChild && anchor.getTime() < cutoff!.getTime()
        })
        .sort((left, right) => Number(left.id) - Number(right.id))
      const page = limit == null ? due : due.slice(0, limit)
      return page.map((row) => ({ id: row.id }))
    },
  }
  return qb
}

function grant(id: number, expiresAt: Date, revokedAt: Date | null = null): Row {
  return { id, expiresAt, revokedAt, recipientEmail: EMAIL, orgId: 7, listId: 1 }
}

describe('marketing guest retention', () => {
  it('QVR-155-AC16 purges 91-day history and leaves an 89-day invite', async () => {
    const db = memoryDb()
    const grants = db.tables.get(MarketingSupportListDownloadGrant)!
    const old = grant(1, new Date(NOW.getTime() - 91 * DAY))
    const young = grant(2, new Date(NOW.getTime() - 89 * DAY))
    const exact = grant(3, new Date(NOW.getTime() - 90 * DAY))
    const revokedAnchor = grant(
      4,
      new Date(NOW.getTime() + DAY),
      new Date(NOW.getTime() - 91 * DAY),
    )
    const bare = grant(5, new Date(NOW.getTime() - 91 * DAY))
    grants.push(old, young, exact, revokedAnchor, bare)
    db.tables.get(MarketingSupportListGuestDownload)!.push(
      {
        id: 10,
        grantId: 1,
        downloadedAt: NOW,
        includesEarlierItems: true,
        mode: 'full',
        rowCount: 1,
      },
      {
        id: 11,
        grantId: 2,
        downloadedAt: NOW,
        includesEarlierItems: false,
        mode: 'runs',
        rowCount: 0,
      },
      {
        id: 12,
        grantId: 4,
        downloadedAt: NOW,
        includesEarlierItems: false,
        mode: 'full',
        rowCount: 1,
      },
    )
    db.tables.get(MarketingSupportListGuestDownloadRun)!.push({ id: 20, downloadId: 10, runId: 8 })
    db.tables
      .get(MarketingGuestOtpAttempt)!
      .push(
        { id: 'attempt-old', grantId: 1, secretHash: 'a'.repeat(64) },
        { id: 'attempt-young', grantId: 2, secretHash: 'b'.repeat(64) },
      )
    const counts = await purgeMarketingGuestRetention(db.dataSource, NOW)
    expect(counts).toEqual({ perRunRows: 1, downloadRows: 2, codeAttempts: 1 })
    expect(db.deleted).toEqual(['per-run', 'download', 'code-attempt'])
    const remainingDownloads = db.tables.get(MarketingSupportListGuestDownload)!
    expect(remainingDownloads.map((row) => row.grantId)).toEqual([2])
    expect(db.tables.get(MarketingSupportListGuestDownloadRun)).toHaveLength(0)
    expect(db.tables.get(MarketingGuestOtpAttempt)!.map((row) => row.grantId)).toEqual([2])
    expect(grants).toHaveLength(5)
    const line = formatMarketingGrantPurgeCounts(counts)
    for (const secret of ['Ada', MEMBER, EMAIL, 'patient.given_name']) {
      expect(line).not.toContain(secret)
    }
    const again = await purgeMarketingGuestRetention(db.dataSource, NOW)
    expect(again).toEqual({ perRunRows: 0, downloadRows: 0, codeAttempts: 0 })
  })

  it('uses the earlier of revoke and expiry, and 90 × 24 hours is not yet due', () => {
    const now = NOW.getTime()
    const earlierRevoke = marketingGuestRetentionAnchor({
      revokedAt: new Date(now - 91 * DAY),
      expiresAt: new Date(now - 10 * DAY),
    })
    expect(earlierRevoke.toISOString()).toBe(new Date(now - 91 * DAY).toISOString())
    expect(isPastMarketingGuestRetention(earlierRevoke, NOW)).toBe(true)
    const laterRevoke = marketingGuestRetentionAnchor({
      revokedAt: new Date(now - 10 * DAY),
      expiresAt: new Date(now - 89 * DAY),
    })
    expect(laterRevoke.toISOString()).toBe(new Date(now - 89 * DAY).toISOString())
    expect(isPastMarketingGuestRetention(laterRevoke, NOW)).toBe(false)
    const exact = new Date(now - 90 * DAY)
    expect(isPastMarketingGuestRetention(exact, NOW)).toBe(false)
  })

  it('continues past a batch of 50', async () => {
    const db = memoryDb()
    const grants = db.tables.get(MarketingSupportListDownloadGrant)!
    const attempts = db.tables.get(MarketingGuestOtpAttempt)!
    for (let id = 1; id <= 51; id += 1) {
      grants.push(grant(id, new Date(NOW.getTime() - 91 * DAY)))
      attempts.push({ id: `attempt-${id}`, grantId: id, secretHash: 'c'.repeat(64) })
    }
    const counts = await purgeMarketingGuestRetention(db.dataSource, NOW)
    expect(counts.codeAttempts).toBe(51)
    expect(attempts).toHaveLength(0)
    expect(grants).toHaveLength(51)
  })

  it('reads one batch of due grant ids and does not load invite payloads', async () => {
    const db = memoryDb()
    const grants = db.tables.get(MarketingSupportListDownloadGrant)!
    const attempts = db.tables.get(MarketingGuestOtpAttempt)!
    grants.push({
      ...grant(1, new Date(NOW.getTime() - 91 * DAY)),
      memberSlugsJson: [MEMBER],
      recipientEmail: EMAIL,
    })
    attempts.push({ id: 'attempt-old', grantId: 1, secretHash: 'a'.repeat(64) })
    await purgeMarketingGuestRetention(db.dataSource, NOW)
    expect(db.grantReads.length).toBeGreaterThan(0)
    for (const read of db.grantReads) {
      expect(read.selected).toEqual(['id'])
      expect(read.limit).toBe(50)
      expect(read.sql).toContain('revoked_at')
      expect(read.sql).toContain('expires_at')
      expect(read.sql).toContain('marketing_support_list_guest_download')
      expect(read.sql).toContain('marketing_guest_otp_attempt')
      expect(read.sql).toContain('(EXISTS')
      expect(read.sql).not.toContain('member_slugs_json')
      expect(read.sql).not.toContain('recipient_email')
    }
    expect(db.finds.filter((read) => read.entity === 'grant')).toEqual([])
    for (const read of db.finds) {
      expect(read.select).toEqual({ id: true })
    }
    expect(JSON.stringify(db.finds)).not.toContain(EMAIL)
    expect(JSON.stringify(db.finds)).not.toContain(MEMBER)
  })
})
