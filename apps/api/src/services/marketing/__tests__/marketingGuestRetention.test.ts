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

function memoryDb() {
  const tables = new Map<unknown, Row[]>([
    [MarketingSupportListDownloadGrant, []],
    [MarketingSupportListGuestDownload, []],
    [MarketingSupportListGuestDownloadRun, []],
    [MarketingGuestOtpAttempt, []],
  ])
  const deleted: string[] = []
  const repo = (entity: unknown) => {
    const rows = tables.get(entity)
    if (rows == null) throw new Error(`Unexpected repository ${String(entity)}`)
    return {
      find: async (options?: FindManyOptions<ObjectLiteral>) =>
        rows.filter((row) => matches(row, options?.where as ObjectLiteral | undefined)),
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
    }
  }
  const dataSource = {
    getRepository: repo,
    transaction: async (fn: (manager: { getRepository: typeof repo }) => Promise<unknown>) =>
      fn({ getRepository: repo }),
  } as unknown as DataSource
  return { dataSource, tables, deleted }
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
})
