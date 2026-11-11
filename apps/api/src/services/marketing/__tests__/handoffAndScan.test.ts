import express from 'express'
import session from 'express-session'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource, FindManyOptions, ObjectLiteral } from 'typeorm'
import { FindOperator } from 'typeorm'
import { listFilename } from '@quiver/types'
import { marketingCsvDisposition } from '../../../http/contentDisposition.js'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { CdrVisit } from '../../../entities/CdrVisit'
import { activePatientSql, isActivePatient } from '../../cdr/activePatient'
import { MarketingSupportList } from '../../../entities/MarketingSupportList'
import { MarketingSupportListDelivery } from '../../../entities/MarketingSupportListDelivery'
import { MarketingGuestOtpAttempt } from '../../../entities/MarketingGuestOtpAttempt'
import { MarketingSupportListDownloadGrant } from '../../../entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListMembership } from '../../../entities/MarketingSupportListMembership'
import { MarketingSupportListGuestDownload } from '../../../entities/MarketingSupportListGuestDownload'
import { MarketingSupportListGuestDownloadRun } from '../../../entities/MarketingSupportListGuestDownloadRun'
import { MarketingSupportListRun } from '../../../entities/MarketingSupportListRun'
import { AuditLog } from '../../../entities/AuditLog'
import { Org } from '../../../entities/Org'
import { RateLimitHit } from '../../../entities/RateLimitHit'
import { OrgFeatureGrant } from '../../../entities/OrgFeatureGrant'
import type { EncryptedFieldService } from '../../crypto/EncryptedFieldService'
import { getGuestSessionCookieName } from '../../../config/env'
import { createGuestRouter } from '../../../routes/guest'
import { createMarketingRouter } from '../../../routes/marketing'
import { workflowEmailService } from '../../email/WorkflowEmailService'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { buildAuditLogRowFromHttpRequest } from '../../../services/audit/AuditLogWriter'
import type * as AuditLogWriterModule from '../../../services/audit/AuditLogWriter'
import type * as ResolveEffectiveFeaturesModule from '../../../services/featureAccess/resolveEffectiveFeatures'
import type { GuestDownloadRequest } from '../marketingGuestDownload.js'
import { createMarketingHandoff } from '../marketingHandoff.js'
import { startMarketingEmailOtp, verifyMarketingEmailOtp } from '../marketingGuestOtp.js'
import { createMarketingSupportListService } from '../marketingSupportListService.js'
import {
  MARKETING_CANDIDATE_SCAN_CEILING,
  MarketingScanCeilingError,
} from '../loadCandidateGraphs.js'

const guestAudits = vi.hoisted(() => [] as Array<Record<string, unknown>>)
const mockResolve = vi.hoisted(() => vi.fn())

vi.mock('../../../services/audit/AuditLogWriter', async () => {
  const actual = await vi.importActual<typeof AuditLogWriterModule>(
    '../../../services/audit/AuditLogWriter',
  )
  return {
    ...actual,
    insertAppendOnlyAuditLogRow: vi.fn(async (_ds: unknown, row: Record<string, unknown>) => {
      guestAudits.push(row)
    }),
  }
})

vi.mock('../../../services/featureAccess/resolveEffectiveFeatures', async () => {
  const actual = await vi.importActual<typeof ResolveEffectiveFeaturesModule>(
    '../../../services/featureAccess/resolveEffectiveFeatures',
  )
  return { ...actual, resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args) }
})

type Row = Record<string, unknown>

function operatorType(value: FindOperator<unknown>): string {
  return value.type
}

function matchesClause(expected: unknown, actual: unknown): boolean {
  if (expected instanceof FindOperator) {
    if (operatorType(expected) === 'isNull') return actual == null
    if (operatorType(expected) === 'moreThan') {
      const left = actual instanceof Date ? actual.getTime() : Number(actual)
      const right =
        expected.value instanceof Date ? expected.value.getTime() : Number(expected.value)
      return left > right
    }
    if (operatorType(expected) === 'in') {
      const values = Array.isArray(expected.value) ? expected.value : [expected.value]
      return values.includes(actual)
    }
    return true
  }
  return actual === expected
}

function matchesWhere(row: Row, where: ObjectLiteral | undefined): boolean {
  if (where == null) return true
  return Object.entries(where).every(([key, expected]) => matchesClause(expected, row[key]))
}

function applyFind(rows: Row[], options?: FindManyOptions<ObjectLiteral>): Row[] {
  return rows.filter((row) => matchesWhere(row, options?.where as ObjectLiteral | undefined))
}

function matchesPatientClause(row: Row, clause: string, params?: Record<string, unknown>): boolean {
  if (clause === activePatientSql('patient')) {
    return isActivePatient({
      ehrSystem: typeof row.ehrSystem === 'number' ? row.ehrSystem : null,
      deactivatedAt: row.deactivatedAt instanceof Date ? row.deactivatedAt : null,
      noahDeletedAt: row.noahDeletedAt instanceof Date ? row.noahDeletedAt : null,
      noahMergedIntoPatientId:
        typeof row.noahMergedIntoPatientId === 'number' ? row.noahMergedIntoPatientId : null,
    })
  }
  if (clause.includes('.orgId = :orgId')) return row.orgId === params?.orgId
  if (clause.includes('.id > :lastId')) return Number(row.id) > Number(params?.lastId)
  if (clause.includes('.id IN (:...ids)')) {
    const ids = params?.ids
    return Array.isArray(ids) && ids.includes(row.id)
  }
  return true
}

function patientQueryBuilder(rows: Row[]) {
  const filters: Array<(row: Row) => boolean> = []
  let limit: number | null = null
  const qb = {
    where(clause: string, params?: Record<string, unknown>) {
      filters.push((row) => matchesPatientClause(row, clause, params))
      return qb
    },
    andWhere(clause: string, params?: Record<string, unknown>) {
      filters.push((row) => matchesPatientClause(row, clause, params))
      return qb
    },
    orderBy() {
      return qb
    },
    take(n: number) {
      limit = n
      return qb
    },
    async getMany() {
      const matched = rows
        .filter((row) => filters.every((fn) => fn(row)))
        .sort((a, b) => Number(a.id) - Number(b.id))
      return limit == null ? matched : matched.slice(0, limit)
    },
    async getCount() {
      return rows.filter((row) => filters.every((fn) => fn(row))).length
    },
  }
  return qb
}

function fakeDb(seed: {
  lists?: Row[]
  memberships?: Row[]
  patients?: Row[]
  grants?: Row[]
  orgs?: Row[]
  featureGrants?: Row[]
  runs?: Row[]
  runsSaved?: Row[]
  throwOnDownloadSave?: boolean
  throwOnAuditInsert?: boolean
}) {
  const tables = new Map<unknown, Row[]>([
    [MarketingSupportList, seed.lists ?? []],
    [MarketingSupportListMembership, seed.memberships ?? []],
    [MarketingSupportListDelivery, []],
    [MarketingSupportListDownloadGrant, seed.grants ?? []],
    [MarketingGuestOtpAttempt, []],
    [MarketingSupportListRun, seed.runs ?? []],
    [MarketingSupportListGuestDownload, []],
    [MarketingSupportListGuestDownloadRun, []],
    [AuditLog, []],
    [CdrPatient, seed.patients ?? []],
    [CdrVisit, []],
    [CdrPatientDevice, []],
    [CdrLineItem, []],
    [Org, seed.orgs ?? [{ id: 7, deactivatedAt: null }]],
    [OrgFeatureGrant, seed.featureGrants ?? []],
    [RateLimitHit, []],
  ])
  let nextRowId = 1000
  function cloneTables(): Map<unknown, Row[]> {
    const copy = new Map<unknown, Row[]>()
    for (const [key, rows] of tables)
      copy.set(
        key,
        rows.map((row) => ({ ...row })),
      )
    return copy
  }
  function restoreTables(copy: Map<unknown, Row[]>): void {
    for (const [key, rows] of tables) {
      const saved = copy.get(key) ?? []
      rows.splice(0, rows.length, ...saved.map((row) => ({ ...row })))
    }
  }
  function bucketFor(row: Row): Row[] {
    if ('memberSlugsJson' in row) return tables.get(MarketingSupportListDownloadGrant)!
    if ('mode' in row) return tables.get(MarketingSupportListGuestDownload)!
    if ('downloadId' in row && 'runId' in row) {
      return tables.get(MarketingSupportListGuestDownloadRun)!
    }
    if ('kind' in row) return tables.get(MarketingSupportListDelivery)!
    return tables.get(MarketingSupportListMembership)!
  }
  const repo = (entity: unknown) => {
    const rows = tables.get(entity)
    if (rows == null) throw new Error(`Unexpected repository: ${String(entity)}`)
    return {
      find: async (options?: FindManyOptions<ObjectLiteral>) => applyFind(rows, options),
      findOne: async (options?: FindManyOptions<ObjectLiteral>) =>
        applyFind(rows, options)[0] ?? null,
      count: async (options?: FindManyOptions<ObjectLiteral>) => applyFind(rows, options).length,
      create: (row: Row) => ({ ...row }),
      delete: async (where: ObjectLiteral) => {
        const doomed = applyFind(rows, { where })
        for (const row of doomed) {
          const index = rows.indexOf(row)
          if (index >= 0) rows.splice(index, 1)
        }
      },
      save: async (row: Row) => {
        if (
          row.id == null &&
          (entity === MarketingSupportListRun || entity === MarketingSupportListMembership)
        ) {
          row.id = nextRowId++
        }
        if (entity === MarketingSupportListRun) seed.runsSaved?.push(row)
        const existing = rows.find((item) => item.id != null && item.id === row.id)
        if (existing != null) Object.assign(existing, row)
        else rows.push(row)
        return row
      },
      createQueryBuilder: () => patientQueryBuilder(rows),
    }
  }
  const rowLocks = new Map<string, Promise<void>>()
  const dataSource = {
    getRepository: repo,
    query: async () => undefined,
    transaction: async (fn: (manager: unknown) => Promise<unknown>) => {
      const snapshot = cloneTables()
      const releases: Array<() => void> = []
      try {
        return await fn({
          getRepository: repo,
          insert: async (entity: unknown, row: Row) => {
            if (entity !== AuditLog) throw new Error(`Unexpected insert ${String(entity)}`)
            if (seed.throwOnAuditInsert) throw new Error('audit insert failed')
            const copy = { ...row }
            tables.get(AuditLog)!.push(copy)
            guestAudits.push(copy)
            return { identifiers: [], generatedMaps: [], raw: [] }
          },
          findOne: async (
            entity: { name?: string },
            options?: FindManyOptions<ObjectLiteral> & { lock?: { mode?: string } },
          ) => {
            if (options?.lock?.mode !== 'pessimistic_write') {
              return repo(entity).findOne(options)
            }
            const peek = await repo(entity).findOne(options)
            const id = peek != null && typeof peek.id === 'number' ? peek.id : null
            if (id == null) return peek
            const key = `${entity.name ?? 'row'}:${id}`
            const previous = rowLocks.get(key) ?? Promise.resolve()
            let release = () => undefined
            const gate = new Promise<void>((resolve) => {
              release = () => {
                resolve()
              }
            })
            rowLocks.set(
              key,
              previous.then(() => gate),
            )
            releases.push(release)
            await previous
            return repo(entity).findOne(options)
          },
          find: async (entity: unknown, options?: FindManyOptions<ObjectLiteral>) =>
            repo(entity).find(options),
          create: (_entity: unknown, row: Row) => ({ ...row }),
          save: async (row: Row) => {
            if ('mode' in row && seed.throwOnDownloadSave) throw new Error('download save failed')
            if (row.id == null) row.id = nextRowId++
            const bucket = bucketFor(row)
            const existing = bucket.find((item) => item.id != null && item.id === row.id)
            if (existing != null) Object.assign(existing, row)
            else bucket.push(row)
            return row
          },
        })
      } catch (err) {
        restoreTables(snapshot)
        throw err
      } finally {
        for (const release of releases) release()
      }
    },
  } as unknown as DataSource
  return { dataSource, tables }
}

const encrypted = {
  encrypt: async (plain: string) => plain,
  decrypt: async (cipher: string) => cipher,
} as unknown as EncryptedFieldService

const LIST_SLUG = 'listslugaaaaaaaaaaaaaa'
const MEMBER_SLUG = 'memberslugaaaaaaaaaaaa'

function listRow(overrides: Row = {}): Row {
  return {
    id: 1,
    slug: LIST_SLUG,
    orgId: 7,
    status: 'active',
    streamDedupe: false,
    criteriaJson: { version: 1, all: [{ type: 'age_min', years: 18 }] },
    columnSelectionJson: ['patient.given_name'],
    webhookUrl: 'https://8.8.8.8/hook',
    webhookMethod: 'POST',
    webhookTemplate: '{{patient.given_name}}',
    webhookHeadersJson: null,
    deactivatedAt: null,
    name: 'List',
    ...overrides,
  }
}

function memberRow(): Row {
  return {
    id: 3,
    slug: MEMBER_SLUG,
    orgId: 7,
    listId: 1,
    patientId: 1,
    triggeringVisitId: null,
    triggeringDeviceId: null,
    triggerKey: 'device:1',
    activatedAt: null,
    activationChannel: null,
    deactivatedAt: null,
  }
}

function patientRow(): Row {
  return {
    id: 1,
    slug: 'patientslugaaaaaaaaaaaa',
    orgId: 7,
    givenName: 'Ada',
    familyName: 'Lovelace',
    preferredName: null,
    displayFullName: 'Ada Lovelace',
    dateOfBirth: '1980-01-15',
    email: null,
    phone: null,
    city: null,
    state: null,
    postalCode: null,
    doNotEmail: false,
    doNotMessage: false,
    deactivatedAt: null,
  }
}

describe('webhook send', () => {
  it('does not activate a hit when the partner returns a non-2xx status', async () => {
    const member = memberRow()
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: [member],
      patients: [patientRow()],
    })
    const handoff = createMarketingHandoff(dataSource, encrypted)
    const result = await handoff.sendWebhook({
      orgId: 7,
      slug: LIST_SLUG,
      partnerFetch: async () => new Response(null, { status: 400 }),
    })
    expect(result.sent).toBe(0)
    expect(result.failed).toBe(1)
    expect(member.activatedAt).toBeNull()
  })

  it('does not call the partner when the template has an unknown token', async () => {
    const member = memberRow()
    let calls = 0
    const { dataSource } = fakeDb({
      lists: [listRow({ webhookTemplate: '{{patient.given_name}} {{nope.field}}' })],
      memberships: [member],
      patients: [patientRow()],
    })
    const handoff = createMarketingHandoff(dataSource, encrypted)
    const result = await handoff.sendWebhook({
      orgId: 7,
      slug: LIST_SLUG,
      partnerFetch: async () => {
        calls += 1
        return new Response(null, { status: 200 })
      },
    })
    expect(calls).toBe(0)
    expect(result.failed).toBe(1)
    expect(member.activatedAt).toBeNull()
  })

  it('does not retry a timeout, and retries one completed 5xx', async () => {
    const timedOut = memberRow()
    let timeouts = 0
    const timeoutDb = fakeDb({
      lists: [listRow()],
      memberships: [timedOut],
      patients: [patientRow()],
    })
    const timeoutResult = await createMarketingHandoff(timeoutDb.dataSource, encrypted).sendWebhook(
      {
        orgId: 7,
        slug: LIST_SLUG,
        partnerFetch: async () => {
          timeouts += 1
          throw new Error('webhook_timeout')
        },
      },
    )
    expect(timeouts).toBe(1)
    expect(timeoutResult.failed).toBe(1)
    expect(timedOut.activatedAt).toBeNull()

    const retried = memberRow()
    let calls = 0
    const retryDb = fakeDb({
      lists: [listRow()],
      memberships: [retried],
      patients: [patientRow()],
    })
    const retryResult = await createMarketingHandoff(retryDb.dataSource, encrypted).sendWebhook({
      orgId: 7,
      slug: LIST_SLUG,
      partnerFetch: async () => {
        calls += 1
        return new Response(null, { status: calls === 1 ? 500 : 200 })
      },
    })
    expect(calls).toBe(2)
    expect(retryResult.sent).toBe(1)
    expect(retried.activatedAt).not.toBeNull()
  })

  it('does not leave a list row when the webhook URL is private', async () => {
    const { dataSource, tables } = fakeDb({})
    const service = createMarketingSupportListService(dataSource, encrypted)
    await expect(
      service.create(7, 1, {
        name: 'Bad',
        criteria: { version: 1, all: [{ type: 'age_min', years: 18 }] },
        webhook: { url: 'https://10.1.2.3/hook', method: 'POST', template: '', headers: [] },
      }),
    ).rejects.toMatchObject({ code: 'private_host' })
    expect(tables.get(MarketingSupportList)).toHaveLength(0)
  })

  it('does not encrypt a header name that is not a token', async () => {
    let encryptedCount = 0
    const fields = {
      encrypt: async (plain: string) => {
        encryptedCount += 1
        return plain
      },
      decrypt: async (cipher: string) => cipher,
    } as unknown as EncryptedFieldService
    const { dataSource } = fakeDb({ lists: [listRow()] })
    const handoff = createMarketingHandoff(dataSource, fields)
    const list = listRow()
    await expect(
      handoff.saveWebhook(list as never, {
        url: 'https://8.8.8.8/hook',
        method: 'POST',
        template: '',
        headers: [{ name: 'Bad Name', value: 'secret' }],
      }),
    ).rejects.toMatchObject({ code: 'invalid_header_name' })
    expect(encryptedCount).toBe(0)
  })
})

describe('marketing guest csv invite', () => {
  const mailer = {
    sent: [] as Array<{ to: string; linkUrl: string; listName: string }>,
    async sendInvite(params: { to: string; linkUrl: string; listName: string }) {
      this.sent.push(params)
    },
  }

  function guestDownloadRequest(
    sessionGrantSlug = 'grantslugaaaaaaaaaaaaaa',
  ): GuestDownloadRequest {
    return {
      sessionGrantSlug,
      buildAuditRow: (facts) => ({
        action: 'marketing_support_list.download',
        actorUserId: null,
        actorOrgId: facts.orgId,
        effectiveOrgId: facts.orgId,
        actorGrantId: null,
        resourceType: 'marketing_support_list_download',
        resourceId: facts.grantId,
        details: {
          grantSlug: facts.grantSlug,
          rowCount: facts.rowCount,
        },
        ipAddress: '203.0.113.10',
      }),
    }
  }

  function grant(overrides: Row = {}): Row {
    return {
      id: 9,
      slug: 'grantslugaaaaaaaaaaaaaa',
      orgId: 7,
      listId: 1,
      recipientEmail: 'a@example.com',
      expiresAt: new Date(Date.now() + 60_000),
      verifiedAt: null,
      downloadedAt: null,
      revokedAt: null,
      memberSlugsJson: [MEMBER_SLUG],
      columnKeysJson: ['patient.given_name'],
      createdAt: new Date(),
      ...overrides,
    }
  }

  function harness(
    overrides: {
      grant?: Row
      grants?: Row[]
      feature?: boolean
      list?: Row
      memberships?: Row[]
      patients?: Row[]
    } = {},
  ) {
    return fakeDb({
      lists: [overrides.list ?? listRow()],
      memberships: overrides.memberships ?? [memberRow()],
      patients: overrides.patients ?? [patientRow()],
      grants: overrides.grants ?? [overrides.grant ?? grant()],
      featureGrants:
        overrides.feature === false
          ? []
          : [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
  }

  it('emails a fragment link with no code and dedupes one body', async () => {
    mailer.sent = []
    const { dataSource, tables } = fakeDb({
      lists: [listRow({ name: 'North Clinic Recall' })],
      memberships: [memberRow()],
      patients: [patientRow()],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const handoff = createMarketingHandoff(dataSource, encrypted, mailer)
    const issued = await handoff.issueDownload({
      orgId: 7,
      slug: LIST_SLUG,
      userId: 1,
      emails: ['A@Example.com', 'a@example.com'],
    })
    expect(issued.items).toHaveLength(1)
    expect(issued.items[0]?.maskedEmail).toBe('a***@example.com')
    expect(mailer.sent).toHaveLength(1)
    const [grant] = tables.get(MarketingSupportListDownloadGrant) ?? []
    expect(grant?.slug).toMatch(/^[a-z0-9]{24}$/)
    const link = new URL(mailer.sent[0]?.linkUrl ?? '')
    expect(link.origin + link.pathname).toBe('http://localhost:3003/m')
    expect(link.search).toBe('')
    expect(link.hash).toBe(`#${grant?.slug}`)
    expect(link.href).not.toContain('North')
    expect(mailer.sent[0]?.listName).toBe('North Clinic Recall')
    await expect(
      handoff.issueDownload({
        orgId: 7,
        slug: LIST_SLUG,
        userId: 1,
        emails: ['a@example.com'],
      }),
    ).rejects.toMatchObject({ code: 'active_grant' })
    expect(issued.unsent).toEqual([])
  })

  it('keeps an earlier invite when a later send throws', async () => {
    let failedOnce = false
    const flaky = {
      async sendInvite(params: { to: string; linkUrl: string; listName: string }) {
        if (params.to === 'b@example.com' && !failedOnce) {
          failedOnce = true
          throw new Error('ses down')
        }
      },
    }
    const { dataSource, tables } = fakeDb({
      lists: [listRow()],
      memberships: [memberRow()],
      patients: [patientRow()],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const handoff = createMarketingHandoff(dataSource, encrypted, flaky)
    const issued = await handoff.issueDownload({
      orgId: 7,
      slug: LIST_SLUG,
      userId: 1,
      emails: ['a@example.com', 'b@example.com'],
    })
    expect(issued.items).toHaveLength(1)
    expect(issued.items[0]?.maskedEmail).toBe('a***@example.com')
    expect(issued.unsent).toEqual(['b@example.com'])
    const grants = tables.get(MarketingSupportListDownloadGrant) ?? []
    const kept = grants.find((row) => row.recipientEmail === 'a@example.com')
    const dropped = grants.find((row) => row.recipientEmail === 'b@example.com')
    expect(kept?.revokedAt).toBeNull()
    expect(dropped?.revokedAt).toBeInstanceOf(Date)
    const retry = await handoff.issueDownload({
      orgId: 7,
      slug: LIST_SLUG,
      userId: 1,
      emails: ['b@example.com'],
    })
    expect(retry.items).toHaveLength(1)
    expect(retry.unsent).toEqual([])
  })

  it('allows a new invite after revoke', async () => {
    mailer.sent = []
    const row = grant({ revokedAt: new Date() })
    const { dataSource } = harness({ grants: [row] })
    const handoff = createMarketingHandoff(dataSource, encrypted, mailer)
    const issued = await handoff.issueDownload({
      orgId: 7,
      slug: LIST_SLUG,
      userId: 1,
      emails: ['a@example.com'],
    })
    expect(issued.items).toHaveLength(1)
  })

  it('refuses download when the grant is expired, revoked, paused, or the flag is off', async () => {
    const expired = createMarketingHandoff(
      harness({ grant: grant({ expiresAt: new Date(Date.now() - 1000) }) }).dataSource,
      encrypted,
    )
    const revoked = createMarketingHandoff(
      harness({ grant: grant({ revokedAt: new Date() }) }).dataSource,
      encrypted,
    )
    const flagged = createMarketingHandoff(harness({ feature: false }).dataSource, encrypted)
    const paused = createMarketingHandoff(
      harness({ list: listRow({ status: 'paused' }) }).dataSource,
      encrypted,
    )
    const request = guestDownloadRequest()
    await expect(expired.downloadGrantCsv(9, new Date(), request)).rejects.toMatchObject({
      code: 'expired',
    })
    await expect(revoked.downloadGrantCsv(9, new Date(), request)).rejects.toMatchObject({
      code: 'revoked',
    })
    await expect(flagged.downloadGrantCsv(9, new Date(), request)).rejects.toMatchObject({
      code: 'flag_off',
    })
    await expect(paused.downloadGrantCsv(9, new Date(), request)).rejects.toMatchObject({
      code: 'paused',
    })
  })

  it('omits a missing slug and a null graph, and leaves a webhook activation alone', async () => {
    const kept = memberRow()
    const webhook = {
      ...memberRow(),
      id: 4,
      slug: 'memberslugbbbbbbbbbbbbbb',
      patientId: 2,
      activatedAt: new Date('2026-01-01T00:00:00.000Z'),
      activationChannel: 'webhook',
    }
    const missingPatient = {
      ...memberRow(),
      id: 5,
      slug: 'memberslugcccccccccccccccc',
      patientId: 3,
      activatedAt: null,
      activationChannel: null,
    }
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: [kept, webhook, missingPatient],
      patients: [patientRow(), { ...patientRow(), id: 2, givenName: 'Grace' }],
      grants: [
        grant({
          memberSlugsJson: [MEMBER_SLUG, webhook.slug, missingPatient.slug, 'not-in-org'],
        }),
      ],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const handoff = createMarketingHandoff(dataSource, encrypted)
    const now = new Date('2026-10-15T04:30:00.000Z')
    const first = await handoff.downloadGrantCsv(9, now, guestDownloadRequest())
    expect(first.csv).toContain('Ada')
    expect(first.csv).toContain('Grace')
    expect(first.filename).toBe(listFilename('List', now))
    expect(marketingCsvDisposition(first.filename, now)).toBe(
      `attachment; filename="${listFilename('List', now)}"`,
    )
    expect(first.rowCount).toBe(2)
    expect(kept.activatedAt).not.toBeNull()
    expect(kept.activationChannel).toBe('otp')
    expect(missingPatient.activatedAt).toBeNull()
    expect(webhook.activationChannel).toBe('webhook')
    const second = await handoff.downloadGrantCsv(9, new Date(), guestDownloadRequest())
    expect(second.rowCount).toBe(2)
    expect(kept.activationChannel).toBe('otp')
  })

  it('keeps CSV headers on the frozen column keys after the list selection changes', async () => {
    const list = listRow({ columnSelectionJson: ['patient.given_name'] })
    const { dataSource } = harness({
      list,
      grant: grant({ columnKeysJson: ['patient.given_name'] }),
    })
    list.columnSelectionJson = ['patient.email', 'patient.phone', 'patient.family_name']
    const handoff = createMarketingHandoff(dataSource, encrypted)
    const file = await handoff.downloadGrantCsv(9, new Date(), guestDownloadRequest())
    expect(file.csv.split('\r\n')[0]).toBe('patient.given_name')
    expect(file.csv).not.toContain('patient.email')
    expect(file.csv).toContain('Ada')
  })

  it('names the staff csv from the list and leaves the body cells in place', async () => {
    const now = new Date('2026-10-15T04:30:00.000Z')
    const { dataSource } = fakeDb({
      lists: [listRow({ name: 'Hearing Aid Upgrades (2025+)' })],
      memberships: [memberRow()],
      patients: [patientRow()],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const service = createMarketingSupportListService(dataSource, encrypted)
    const file = await service.buildMembershipCsv(7, LIST_SLUG, now)
    expect(file.filename).toBe(listFilename('Hearing Aid Upgrades (2025+)', now))
    expect(file.body.split('\r\n')[0]).toBe('patient.given_name')
    expect(file.body).toContain('Ada')
    expect(marketingCsvDisposition(file.filename, now)).toMatch(
      /^attachment; filename="[a-z0-9-]{1,60}_\d{4}-\d{2}-\d{2}\.csv"$/,
    )
  })

  it('refuses OTP send and verify on the same matrix as download', async () => {
    const paused = harness({ list: listRow({ status: 'paused' }) }).dataSource
    await expect(startMarketingEmailOtp(paused, 9)).rejects.toMatchObject({ code: 'paused' })
    await expect(verifyMarketingEmailOtp(paused, 9, 'attempt', '000000')).rejects.toMatchObject({
      code: 'paused',
    })
    const expired = harness({ grant: grant({ expiresAt: new Date(Date.now() - 1000) }) }).dataSource
    await expect(startMarketingEmailOtp(expired, 9)).rejects.toMatchObject({ code: 'expired' })
    const revoked = harness({ grant: grant({ revokedAt: new Date() }) }).dataSource
    await expect(verifyMarketingEmailOtp(revoked, 9, 'attempt', '000000')).rejects.toMatchObject({
      code: 'revoked',
    })
    const flagged = harness({ feature: false }).dataSource
    await expect(startMarketingEmailOtp(flagged, 9)).rejects.toMatchObject({ code: 'flag_off' })
  })

  function guestApp(dataSource: DataSource) {
    const app = express()
    app.use(express.json())
    app.use(
      session({
        name: getGuestSessionCookieName(),
        secret: 'test-secret-test-secret',
        resave: false,
        saveUninitialized: false,
      }),
    )
    app.post('/test/visit-session', (req, res) => {
      const guest = req.session as unknown as Record<string, unknown>
      guest.guestPurpose = 'workflow'
      guest.guestGrantId = 1
      guest.workflowAssignmentId = 2
      guest.ownerOrgId = 7
      guest.verifiedAt = new Date().toISOString()
      req.session.save(() => {
        res.status(204).end()
      })
    })
    app.post('/test/legacy-marketing-session', (req, res) => {
      const guest = req.session as unknown as Record<string, unknown>
      guest.guestPurpose = 'marketing_support_list'
      guest.marketingGrantId = 9
      guest.marketingGrantSlug = 'grantslugaaaaaaaaaaaaaa'
      guest.ownerOrgId = 7
      guest.verifiedAt = new Date().toISOString()
      req.session.save(() => {
        res.status(204).end()
      })
    })
    app.use('/guest', createGuestRouter(dataSource))
    return app
  }

  it('keeps a second browser unauthorized on GET /guest/marketing/csv after the grant is verified', async () => {
    guestAudits.length = 0
    const { dataSource } = harness({ list: listRow({ name: 'North Clinic Recall' }) })
    const app = guestApp(dataSource)
    const browserA = request.agent(app)
    const browserB = request.agent(app)
    const sent: string[] = []
    vi.spyOn(workflowEmailService, 'sendMarketingListOtp').mockImplementation(async (params) => {
      sent.push(params.code)
    })
    vi.spyOn(workflowEmailService, 'sendVerificationOtp').mockResolvedValue()
    vi.spyOn(workflowEmailService, 'sendMarketingCsvInvite').mockResolvedValue()

    await browserA
      .post('/guest/marketing/start')
      .send({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
      .expect(200)
    await browserB
      .post('/guest/marketing/start')
      .send({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
      .expect(200)
    const otp = await browserB
      .post('/guest/marketing/verify/email/start')
      .send({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
      .expect(200)
    expect(otp.body.devCode).toBeUndefined()
    expect(sent).toHaveLength(1)
    await browserB
      .post('/guest/marketing/verify')
      .send({
        grantSlug: 'grantslugaaaaaaaaaaaaaa',
        attemptId: otp.body.attemptId,
        code: sent[0],
      })
      .expect(200)
    const downloaded = await browserB
      .get('/guest/marketing/csv')
      .query({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
      .expect(200)
    expect(downloaded.headers['content-type']).toContain('text/csv')
    expect(downloaded.headers['content-disposition']).toMatch(
      /^attachment; filename="north-clinic-recall_\d{4}-\d{2}-\d{2}\.csv"$/,
    )
    expect(downloaded.text).toContain('Ada')
    await browserA
      .get('/guest/marketing/csv')
      .query({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
      .expect(401)
    expect(workflowEmailService.sendMarketingCsvInvite).not.toHaveBeenCalled()
    expect(workflowEmailService.sendVerificationOtp).not.toHaveBeenCalled()
    for (const row of guestAudits) {
      expect(row.actorGrantId).toBeNull()
    }
    expect(guestAudits.map((row) => row.action)).toEqual([
      'marketing_support_list.otp_verified',
      'marketing_support_list.download',
    ])
    expect(JSON.stringify(guestAudits)).not.toContain('North Clinic Recall')
  })

  it('does not send mail when the landing page starts the session', async () => {
    const invite = vi.spyOn(workflowEmailService, 'sendMarketingCsvInvite').mockResolvedValue()
    const otp = vi.spyOn(workflowEmailService, 'sendMarketingListOtp').mockResolvedValue()
    const care = vi.spyOn(workflowEmailService, 'sendVerificationOtp').mockResolvedValue()
    const { dataSource } = harness({ list: listRow({ name: 'North Clinic Recall' }) })
    const started = await request(guestApp(dataSource))
      .post('/guest/marketing/start')
      .send({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
      .expect(200)
    expect(started.body).toEqual({
      grantSlug: 'grantslugaaaaaaaaaaaaaa',
      listName: 'North Clinic Recall',
    })
    expect(invite).not.toHaveBeenCalled()
    expect(otp).not.toHaveBeenCalled()
    expect(care).not.toHaveBeenCalled()
  })

  it('returns the same invalid body with no list name for every failed start', async () => {
    const past = new Date(Date.now() - 1000)
    const cases = [
      harness({
        grant: grant({ expiresAt: past }),
        list: listRow({ name: 'North Clinic Recall' }),
      }),
      harness({
        grant: grant({ revokedAt: new Date() }),
        list: listRow({ name: 'North Clinic Recall' }),
      }),
      harness({ list: listRow({ status: 'paused', name: 'North Clinic Recall' }) }),
      harness({ list: listRow({ deactivatedAt: new Date(), name: 'North Clinic Recall' }) }),
      harness({ grants: [], list: listRow({ name: 'North Clinic Recall' }) }),
      harness({ feature: false, list: listRow({ name: 'North Clinic Recall' }) }),
    ]
    const bodies: Array<{ status: number; body: unknown }> = []
    for (const { dataSource } of cases) {
      const res = await request(guestApp(dataSource))
        .post('/guest/marketing/start')
        .send({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
      bodies.push({ status: res.status, body: res.body })
    }
    const empty = await request(guestApp(harness().dataSource))
      .post('/guest/marketing/start')
      .send({ grantSlug: '   ' })
    bodies.push({ status: empty.status, body: empty.body })
    const unknown = await request(guestApp(harness().dataSource))
      .post('/guest/marketing/start')
      .send({ grantSlug: 'unknownslugaaaaaaaaaaaa' })
    bodies.push({ status: unknown.status, body: unknown.body })
    for (const row of bodies) {
      expect(row).toEqual(bodies[0])
      expect(JSON.stringify(row.body)).not.toContain('listName')
      expect(JSON.stringify(row.body)).not.toContain('North Clinic Recall')
    }
    expect(bodies[0]?.status).toBe(400)
  })

  it('omits devCode from a production OTP response', async () => {
    const previous = process.env.QUIVER_ENV
    process.env.QUIVER_ENV = 'prod'
    vi.spyOn(workflowEmailService, 'sendMarketingListOtp').mockRejectedValue(new Error('ses down'))
    try {
      const { dataSource } = harness()
      const browser = request.agent(guestApp(dataSource))
      await browser
        .post('/guest/marketing/start')
        .send({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
        .expect(200)
      const otp = await browser
        .post('/guest/marketing/verify/email/start')
        .send({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
      expect(otp.status).toBe(503)
      expect(otp.body.devCode).toBeUndefined()
      expect(JSON.stringify(otp.body)).not.toContain('devCode')
    } finally {
      process.env.QUIVER_ENV = previous
    }
  })

  it('returns 401 for a visit session on the marketing CSV', async () => {
    const { dataSource } = harness()
    const browser = request.agent(guestApp(dataSource))
    await browser.post('/test/visit-session').expect(204)
    await browser
      .get('/guest/marketing/csv')
      .query({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
      .expect(401)
  })

  const SLUG_A = 'grantslugaaaaaaaaaaaaaa'
  const SLUG_B = 'grantslugbbbbbbbbbbbbbbb'
  const LIST_B = 'listslugbbbbbbbbbbbbbbbb'
  const MEMBER_B = 'memberslugdddddddddddddd'

  function twoListHarness() {
    return fakeDb({
      orgs: [
        { id: 7, deactivatedAt: null },
        { id: 8, deactivatedAt: null },
      ],
      lists: [
        listRow({ name: 'List A' }),
        listRow({ id: 2, slug: LIST_B, orgId: 8, name: 'List B' }),
      ],
      memberships: [
        memberRow(),
        {
          id: 4,
          slug: MEMBER_B,
          orgId: 8,
          listId: 2,
          patientId: 2,
          triggeringVisitId: null,
          triggeringDeviceId: null,
          triggerKey: 'device:2',
          activatedAt: null,
          activationChannel: null,
          deactivatedAt: null,
        },
      ],
      patients: [
        patientRow(),
        {
          id: 2,
          slug: 'patientslugbbbbbbbbbbbbb',
          orgId: 8,
          givenName: 'Grace',
          familyName: 'Quill',
          preferredName: null,
          displayFullName: 'Grace Quill',
          dateOfBirth: '1985-04-02',
          email: null,
          phone: null,
          city: null,
          state: null,
          postalCode: null,
          doNotEmail: false,
          doNotMessage: false,
          deactivatedAt: null,
        },
      ],
      grants: [
        grant({ recipientEmail: 'a@example.com' }),
        grant({
          id: 10,
          slug: SLUG_B,
          orgId: 8,
          listId: 2,
          recipientEmail: 'b@example.com',
          memberSlugsJson: [MEMBER_B],
        }),
      ],
      featureGrants: [
        { orgId: 7, featureKey: 'marketing.support_lists', enabled: true },
        { orgId: 8, featureKey: 'marketing.support_lists', enabled: true },
      ],
    })
  }

  function assertGuestRequired(res: { status: number; body: unknown }) {
    expect(res.status).toBe(401)
    expect(res.body).toMatchObject({
      type: '/problems/auth-required',
      title: 'Guest session required',
    })
    expect(JSON.stringify(res.body)).not.toContain('List A')
  }

  it('downloads each verified grant from one browser session', async () => {
    guestAudits.length = 0
    const sent: string[] = []
    vi.spyOn(workflowEmailService, 'sendMarketingListOtp').mockImplementation(async (params) => {
      sent.push(params.code)
    })
    const { dataSource } = twoListHarness()
    const browser = request.agent(guestApp(dataSource))
    await browser.post('/guest/marketing/start').send({ grantSlug: SLUG_A }).expect(200)
    const otpA = await browser
      .post('/guest/marketing/verify/email/start')
      .send({ grantSlug: SLUG_A })
      .expect(200)
    await browser
      .post('/guest/marketing/verify')
      .send({ grantSlug: SLUG_A, attemptId: otpA.body.attemptId, code: sent[0] })
      .expect(200)
    await browser.post('/guest/marketing/start').send({ grantSlug: SLUG_B }).expect(200)
    const otpB = await browser
      .post('/guest/marketing/verify/email/start')
      .send({ grantSlug: SLUG_B })
      .expect(200)
    await browser
      .post('/guest/marketing/verify')
      .send({ grantSlug: SLUG_B, attemptId: otpB.body.attemptId, code: sent[1] })
      .expect(200)

    const csvA = await browser.get('/guest/marketing/csv').query({ grantSlug: SLUG_A }).expect(200)
    const csvB = await browser.get('/guest/marketing/csv').query({ grantSlug: SLUG_B }).expect(200)
    expect(csvA.headers['content-type']).toContain('text/csv')
    expect(csvB.headers['content-type']).toContain('text/csv')
    expect(csvA.headers['content-disposition']).toMatch(
      /^attachment; filename="list-a_\d{4}-\d{2}-\d{2}\.csv"$/,
    )
    expect(csvB.headers['content-disposition']).toMatch(
      /^attachment; filename="list-b_\d{4}-\d{2}-\d{2}\.csv"$/,
    )
    expect(csvA.text).toContain('Ada')
    expect(csvA.text).not.toContain('Grace')
    expect(csvB.text).toContain('Grace')
    expect(csvB.text).not.toContain('Ada')

    const downloads = guestAudits.filter((row) => row.action === 'marketing_support_list.download')
    expect(downloads.map((row) => row.effectiveOrgId)).toEqual([7, 8])
    expect(downloads.map((row) => (row.details as { grantSlug?: string }).grantSlug)).toEqual([
      SLUG_A,
      SLUG_B,
    ])
    for (const row of downloads) {
      expect(row.actorGrantId).toBeNull()
      expect(row.requestPath).toBe('/guest/marketing/csv')
    }
    const auditJson = JSON.stringify(guestAudits)
    for (const secret of ['Ada', 'Grace', 'List A', 'List B', 'a@example.com', 'b@example.com']) {
      expect(auditJson).not.toContain(secret)
    }
  })

  it('emails and downloads the named grant after another grant is started', async () => {
    const sent: Array<{ to: string; code: string; listName: string }> = []
    vi.spyOn(workflowEmailService, 'sendMarketingListOtp').mockImplementation(async (params) => {
      sent.push(params)
    })
    const { dataSource } = twoListHarness()
    const browser = request.agent(guestApp(dataSource))
    await browser.post('/guest/marketing/start').send({ grantSlug: SLUG_A }).expect(200)
    await browser.post('/guest/marketing/start').send({ grantSlug: SLUG_B }).expect(200)
    await browser
      .post('/guest/marketing/verify/email/start')
      .send({ grantSlug: SLUG_A })
      .expect(200)
    expect(sent[0]).toMatchObject({ to: 'a@example.com', listName: 'List A' })
    const otpB = await browser
      .post('/guest/marketing/verify/email/start')
      .send({ grantSlug: SLUG_B })
      .expect(200)
    await browser
      .post('/guest/marketing/verify')
      .send({ grantSlug: SLUG_B, attemptId: otpB.body.attemptId, code: sent[1]?.code })
      .expect(200)
    await browser.get('/guest/marketing/csv').query({ grantSlug: SLUG_A }).expect(401)
    const csvB = await browser.get('/guest/marketing/csv').query({ grantSlug: SLUG_B }).expect(200)
    expect(csvB.text).toContain('Grace')
  })

  it('returns 401 before mail when the marketing slug is missing or unstarted', async () => {
    const mail = vi.spyOn(workflowEmailService, 'sendMarketingListOtp').mockResolvedValue()
    const { dataSource } = twoListHarness()
    const browser = request.agent(guestApp(dataSource))
    await browser.post('/guest/marketing/start').send({ grantSlug: SLUG_A }).expect(200)
    const cases: Array<{ grantSlug?: unknown }> = [
      {},
      { grantSlug: '' },
      { grantSlug: '   ' },
      { grantSlug: 9 },
      { grantSlug: [SLUG_A] },
      { grantSlug: 'not-a-slug' },
      { grantSlug: '__proto__' },
      { grantSlug: 'unknownslugaaaaaaaaaaaa' },
      { grantSlug: SLUG_B },
    ]
    for (const body of cases) {
      assertGuestRequired(await browser.post('/guest/marketing/verify/email/start').send(body))
      assertGuestRequired(await browser.post('/guest/marketing/verify').send(body))
    }
    const queries: Array<Record<string, unknown> | undefined> = [
      undefined,
      { grantSlug: '' },
      { grantSlug: '   ' },
      { grantSlug: 9 },
      { grantSlug: [SLUG_A, SLUG_B] },
      { grantSlug: 'not-a-slug' },
      { grantSlug: '__proto__' },
      { grantSlug: 'unknownslugaaaaaaaaaaaa' },
      { grantSlug: SLUG_B },
    ]
    for (const query of queries) {
      const req = browser.get('/guest/marketing/csv')
      assertGuestRequired(await (query == null ? req : req.query(query)))
    }
    expect(mail).not.toHaveBeenCalled()
  })

  it('does not let a code for one grant verify or burn the other grant', async () => {
    const sent: string[] = []
    vi.spyOn(workflowEmailService, 'sendMarketingListOtp').mockImplementation(async (params) => {
      sent.push(params.code)
    })
    const { dataSource } = twoListHarness()
    const browser = request.agent(guestApp(dataSource))
    await browser.post('/guest/marketing/start').send({ grantSlug: SLUG_A }).expect(200)
    await browser.post('/guest/marketing/start').send({ grantSlug: SLUG_B }).expect(200)
    const otpA = await browser
      .post('/guest/marketing/verify/email/start')
      .send({ grantSlug: SLUG_A })
      .expect(200)
    const cross = await browser.post('/guest/marketing/verify').send({
      grantSlug: SLUG_B,
      attemptId: otpA.body.attemptId,
      code: sent[0],
    })
    expect(cross.status).not.toBe(200)
    await browser.get('/guest/marketing/csv').query({ grantSlug: SLUG_B }).expect(401)
    await browser
      .post('/guest/marketing/verify')
      .send({ grantSlug: SLUG_A, attemptId: otpA.body.attemptId, code: sent[0] })
      .expect(200)
    const csvA = await browser.get('/guest/marketing/csv').query({ grantSlug: SLUG_A }).expect(200)
    expect(csvA.text).toContain('Ada')
  })

  it('does not honor a cookie that only has the old single marketing slot', async () => {
    const { dataSource } = twoListHarness()
    const browser = request.agent(guestApp(dataSource))
    await browser.post('/test/legacy-marketing-session').expect(204)
    await browser.get('/guest/marketing/csv').query({ grantSlug: SLUG_A }).expect(401)
  })

  it('returns the test-env code when the marketing mailer fails and 401 when the grant id drifted', async () => {
    const previous = process.env.QUIVER_ENV
    process.env.QUIVER_ENV = 'test'
    vi.spyOn(workflowEmailService, 'sendMarketingListOtp').mockRejectedValue(new Error('ses down'))
    try {
      const { dataSource, tables } = twoListHarness()
      const browser = request.agent(guestApp(dataSource))
      await browser.post('/guest/marketing/start').send({ grantSlug: SLUG_A }).expect(200)
      const otp = await browser
        .post('/guest/marketing/verify/email/start')
        .send({ grantSlug: SLUG_A })
        .expect(200)
      expect(otp.body.devCode).toMatch(/^\d{6}$/)
      const row = tables
        .get(MarketingSupportListDownloadGrant)
        ?.find((item) => item.slug === SLUG_A)
      if (row != null) row.id = 11
      const drifted = await browser
        .post('/guest/marketing/verify/email/start')
        .send({ grantSlug: SLUG_A })
      expect(drifted.status).toBe(401)
      expect(drifted.body.title).toBe('Guest session required')
    } finally {
      process.env.QUIVER_ENV = previous
    }
  })

  it('keeps a non-string start on the invalid-link response', async () => {
    const { dataSource } = harness({ list: listRow({ name: 'List A' }) })
    const app = guestApp(dataSource)
    const numeric = await request(app).post('/guest/marketing/start').send({ grantSlug: 9 })
    const arrayBody = await request(app).post('/guest/marketing/start').send([SLUG_A])
    expect(numeric.status).toBe(400)
    expect(arrayBody.body).toEqual(numeric.body)
    expect(JSON.stringify(numeric.body)).not.toContain('List A')
  })

  it('refuses verify and download when the named grant can no longer be retrieved', async () => {
    guestAudits.length = 0
    const sent: string[] = []
    vi.spyOn(workflowEmailService, 'sendMarketingListOtp').mockImplementation(async (params) => {
      sent.push(params.code)
    })
    const { dataSource, tables } = twoListHarness()
    const browser = request.agent(guestApp(dataSource))
    await browser.post('/guest/marketing/start').send({ grantSlug: SLUG_A }).expect(200)
    const otpA = await browser
      .post('/guest/marketing/verify/email/start')
      .send({ grantSlug: SLUG_A })
      .expect(200)
    const grantRow = tables
      .get(MarketingSupportListDownloadGrant)
      ?.find((item) => item.slug === SLUG_A)
    if (grantRow != null) grantRow.recipientEmail = null
    await browser
      .post('/guest/marketing/verify')
      .send({ grantSlug: SLUG_A, attemptId: otpA.body.attemptId, code: sent[0] })
      .expect(200)
    const verified = guestAudits.find((row) => row.action === 'marketing_support_list.otp_verified')
    expect((verified?.details as { maskedEmail?: unknown }).maskedEmail).toBeNull()

    const lists = tables.get(MarketingSupportList)
    const listA = lists?.find((item) => item.id === 1)
    if (listA != null) listA.status = 'paused'
    const pausedCsv = await browser.get('/guest/marketing/csv').query({ grantSlug: SLUG_A })
    expect(pausedCsv.status).toBe(400)
    if (listA != null) listA.status = 'active'
    if (grantRow != null) grantRow.slug = 'grantslugcccccccccccccccc'
    await browser.get('/guest/marketing/csv').query({ grantSlug: SLUG_A }).expect(401)

    await browser.post('/guest/marketing/start').send({ grantSlug: SLUG_B }).expect(200)
    const listB = lists?.find((item) => item.id === 2)
    if (listB != null) listB.status = 'paused'
    const pausedMail = await browser
      .post('/guest/marketing/verify/email/start')
      .send({ grantSlug: SLUG_B })
    expect(pausedMail.status).toBe(400)
    const pausedVerify = await browser
      .post('/guest/marketing/verify')
      .send({ grantSlug: SLUG_B, attemptId: 'attempt', code: '000000' })
    expect(pausedVerify.status).toBe(400)
  })

  it('does not turn an unexpected marketing failure into the invalid-link response', async () => {
    const { dataSource, tables } = harness()
    const app = guestApp(dataSource)
    tables.delete(MarketingSupportList)
    const res = await request(app)
      .post('/guest/marketing/start')
      .send({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
    expect(res.status).toBe(500)
    expect(JSON.stringify(res.body)).not.toContain('Link unavailable')
  })

  const R1 = 'r1r1r1r1r1r1r1r1r1r1r1r1'
  const R2 = 'r2r2r2r2r2r2r2r2r2r2r2r2'
  const R3 = 'r3r3r3r3r3r3r3r3r3r3r3r3'
  const R4 = 'r4r4r4r4r4r4r4r4r4r4r4r4'
  const GRANT = 'grantslugaaaaaaaaaaaaaa'
  const INVALID_LINK =
    '{"type":"/problems/guest-link-invalid","title":"Link unavailable","status":400,"detail":"This link is invalid, expired, or no longer available."}'

  function expectInvalidLink(res: {
    status: number
    text: string
    headers: Record<string, unknown>
  }) {
    expect(res.status).toBe(400)
    expect(String(res.headers['content-type'])).toContain('application/problem+json')
    expect(res.text).toBe(INVALID_LINK)
  }

  function runRow(id: number, slug: string, evaluationAt: string, listId = 1, orgId = 7): Row {
    return {
      id,
      slug,
      orgId,
      listId,
      startedAt: new Date(evaluationAt),
      finishedAt: new Date(evaluationAt),
      evaluationAt: new Date(evaluationAt),
      matchCount: 1,
      newHitCount: 1,
      status: 'completed',
      errorCode: null,
    }
  }

  function namedMember(partial: Row): Row {
    return {
      ...memberRow(),
      hitAt: new Date('2026-11-01T00:00:00.000Z'),
      firstAddedRunId: null,
      lastRunId: null,
      deactivatedAt: null,
      ...partial,
    }
  }

  function namedPatient(id: number, givenName: string): Row {
    return { ...patientRow(), id, givenName, displayFullName: givenName }
  }

  async function verifiedAgent(dataSource: DataSource, slug = GRANT) {
    const sent: string[] = []
    vi.spyOn(workflowEmailService, 'sendMarketingListOtp').mockImplementation(async (params) => {
      sent.push(params.code)
    })
    const browser = request.agent(guestApp(dataSource))
    await browser.post('/guest/marketing/start').send({ grantSlug: slug }).expect(200)
    const otp = await browser
      .post('/guest/marketing/verify/email/start')
      .send({ grantSlug: slug })
      .expect(200)
    await browser
      .post('/guest/marketing/verify')
      .send({ grantSlug: slug, attemptId: otp.body.attemptId, code: sent.at(-1) })
      .expect(200)
    return browser
  }

  it('QVR-155-AC1 returns the runs allowlist newest first', async () => {
    const outside = namedMember({
      id: 35,
      slug: 'memberslugeeeeeeeeeeee',
      patientId: 5,
      firstAddedRunId: 14,
    })
    const members = [
      namedMember({ id: 31, slug: 'memberslugaaaaaaaaaaaa', patientId: 1, firstAddedRunId: 11 }),
      namedMember({ id: 32, slug: 'memberslugbbbbbbbbbbbb', patientId: 2, firstAddedRunId: 12 }),
      namedMember({ id: 33, slug: 'memberslugcccccccccccc', patientId: 3, firstAddedRunId: 13 }),
      namedMember({ id: 34, slug: 'memberslugdddddddddddd', patientId: 4, firstAddedRunId: null }),
      outside,
    ]
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: members,
      grants: [
        grant({ memberSlugsJson: members.filter((row) => row !== outside).map((row) => row.slug) }),
      ],
      runs: [
        runRow(11, R1, '2026-11-01T00:00:00.000Z'),
        runRow(12, R2, '2026-11-02T00:00:00.000Z'),
        runRow(13, R3, '2026-11-03T00:00:00.000Z'),
        runRow(14, R4, '2026-11-04T00:00:00.000Z'),
      ],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    const before = guestAudits.length
    const res = await browser.get('/guest/marketing/runs').query({ grantSlug: GRANT }).expect(200)
    expect(guestAudits).toHaveLength(before)
    expect(Object.keys(res.body).sort()).toEqual(['earlierItems', 'lastDownloadedAt', 'runs'])
    expect(res.body.runs.map((row: { runSlug: string }) => row.runSlug)).toEqual([R3, R2, R1])
    expect(res.body.runs.map((row: { runSlug: string }) => row.runSlug)).not.toContain(R4)
    for (const row of res.body.runs) {
      expect(Object.keys(row).sort()).toEqual([
        'downloadedByYou',
        'evaluationAt',
        'runSlug',
        'snapshotLiveCount',
      ])
      expect(row.downloadedByYou).toBe(false)
      expect(row.snapshotLiveCount).toBe(1)
    }
    expect(res.body.earlierItems).toEqual({ snapshotLiveCount: 1, downloadedByYou: false })
    expect(res.body.lastDownloadedAt).toBeNull()
    expect(JSON.stringify(res.body)).not.toContain('matchCount')
    expect(JSON.stringify(res.body)).not.toContain('newHitCount')
    expect(JSON.stringify(res.body)).not.toContain('downloaded by anyone')
    expect(JSON.stringify(res.body)).not.toContain('@')
  })

  it('QVR-155 rechecks the locked grant and writes nothing when it was revoked after the first check', async () => {
    const row = grant()
    const { dataSource, tables } = fakeDb({
      lists: [listRow()],
      memberships: [namedMember({ id: 31, slug: MEMBER_SLUG, patientId: 1, firstAddedRunId: 11 })],
      patients: [namedPatient(1, 'Ada')],
      grants: [row],
      runs: [runRow(11, R1, '2026-11-01T00:00:00.000Z')],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    const downloadsBefore = guestAudits.filter(
      (item) => item.action === 'marketing_support_list.download',
    ).length
    const source = dataSource as unknown as {
      transaction: (fn: (manager: unknown) => Promise<unknown>) => Promise<unknown>
    }
    const inner = source.transaction.bind(source)
    source.transaction = async (fn: (manager: unknown) => Promise<unknown>) => {
      row.revokedAt = new Date()
      return inner(fn)
    }
    const res = await browser.get('/guest/marketing/csv').query({ grantSlug: GRANT })
    expectInvalidLink(res)
    expect(tables.get(MarketingSupportListGuestDownload)).toHaveLength(0)
    expect(tables.get(MarketingSupportListGuestDownloadRun)).toHaveLength(0)
    expect(tables.get(MarketingSupportListDelivery)).toHaveLength(0)
    expect(
      guestAudits.filter((item) => item.action === 'marketing_support_list.download'),
    ).toHaveLength(downloadsBefore)
  })

  it('QVR-155-AC2 keeps a no-selection CSV identical for null and set first-added runs', async () => {
    const members = [
      namedMember({ id: 31, slug: 'memberslugaaaaaaaaaaaa', patientId: 1, firstAddedRunId: 11 }),
      namedMember({ id: 32, slug: 'memberslugbbbbbbbbbbbb', patientId: 2, firstAddedRunId: null }),
    ]
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: members,
      patients: [namedPatient(1, 'Ada'), namedPatient(2, 'Grace')],
      grants: [grant({ memberSlugsJson: members.map((row) => row.slug) })],
      runs: [runRow(11, R1, '2026-11-01T00:00:00.000Z')],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    const res = await browser.get('/guest/marketing/csv').query({ grantSlug: GRANT }).expect(200)
    expect(res.text).toBe('patient.given_name\r\nAda\r\nGrace\r\n')
  })

  it('QVR-155-AC3 exports only the selected first-added runs', async () => {
    const members = [
      namedMember({
        id: 31,
        slug: 'memberslugaaaaaaaaaaaa',
        patientId: 1,
        firstAddedRunId: 11,
        lastRunId: 12,
      }),
      namedMember({ id: 32, slug: 'memberslugbbbbbbbbbbbb', patientId: 2, firstAddedRunId: 12 }),
      namedMember({ id: 33, slug: 'memberslugcccccccccccc', patientId: 3, firstAddedRunId: 13 }),
      namedMember({ id: 34, slug: 'memberslugdddddddddddd', patientId: 4, firstAddedRunId: null }),
    ]
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: members,
      patients: [
        namedPatient(1, 'Ada'),
        namedPatient(2, 'Grace'),
        namedPatient(3, 'Lin'),
        namedPatient(4, 'Bea'),
      ],
      grants: [grant({ memberSlugsJson: members.map((row) => row.slug) })],
      runs: [
        runRow(11, R1, '2026-11-01T00:00:00.000Z'),
        runRow(12, R2, '2026-11-02T00:00:00.000Z'),
        runRow(13, R3, '2026-11-03T00:00:00.000Z'),
      ],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    const selected = await browser
      .get('/guest/marketing/csv')
      .query({ grantSlug: GRANT, runSlug: [R2, R3] })
      .expect(200)
    expect(selected.text).toBe('patient.given_name\r\nGrace\r\nLin\r\n')
    expect(selected.text).not.toContain('Ada')
    expect(selected.text).not.toContain('Bea')
    const withEarlier = await browser
      .get('/guest/marketing/csv')
      .query({ grantSlug: GRANT, runSlug: [R2, R3], earlierItems: '1' })
      .expect(200)
    expect(withEarlier.text).toBe('patient.given_name\r\nGrace\r\nLin\r\nBea\r\n')
  })

  it('QVR-155-AC4 refuses a bad selection with the invalid-link body and writes nothing', async () => {
    const outside = namedMember({
      id: 35,
      slug: 'memberslugeeeeeeeeeeee',
      patientId: 5,
      firstAddedRunId: 15,
    })
    const members = [
      namedMember({ id: 32, slug: 'memberslugbbbbbbbbbbbb', patientId: 2, firstAddedRunId: 12 }),
      outside,
    ]
    const { dataSource, tables } = fakeDb({
      lists: [listRow(), listRow({ id: 2, slug: 'listslugbbbbbbbbbbbbbb', orgId: 8 })],
      memberships: members,
      patients: [namedPatient(2, 'Grace')],
      grants: [
        grant({ memberSlugsJson: ['memberslugbbbbbbbbbbbb'] }),
        grant({
          id: 10,
          slug: 'grantslugbbbbbbbbbbbbbb',
          orgId: 8,
          listId: 2,
          recipientEmail: 'b@example.com',
        }),
      ],
      orgs: [
        { id: 7, deactivatedAt: null },
        { id: 8, deactivatedAt: null },
      ],
      runs: [
        runRow(12, R2, '2026-11-02T00:00:00.000Z'),
        runRow(14, R4, '2026-11-04T00:00:00.000Z'),
        runRow(15, R3, '2026-11-03T00:00:00.000Z'),
        runRow(16, 'r5r5r5r5r5r5r5r5r5r5r5r5', '2026-11-05T00:00:00.000Z', 2, 8),
      ],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    const downloadsBefore = guestAudits.filter(
      (row) => row.action === 'marketing_support_list.download',
    ).length
    const listed = await browser
      .get('/guest/marketing/runs')
      .query({ grantSlug: GRANT })
      .expect(200)
    expect(listed.body.runs.map((row: { runSlug: string }) => row.runSlug)).not.toContain(R4)
    const tooMany = Array.from({ length: 101 }, (_, index) => `q${String(index).padStart(4, '0')}`)
    const cases = [
      { runSlug: R4 },
      { runSlug: 'r5r5r5r5r5r5r5r5r5r5r5r5' },
      { runSlug: R3 },
      { runSlug: tooMany },
      { runSlug: '!!!' },
      { earlierItems: 'yes' },
      { earlierItems: ['1', '1'] },
      { runSlug: [R2, 'notaslug'] },
    ]
    for (const query of cases) {
      const res = await browser.get('/guest/marketing/csv').query({ grantSlug: GRANT, ...query })
      expectInvalidLink(res)
    }
    expect(tables.get(MarketingSupportListGuestDownload)).toHaveLength(0)
    expect(tables.get(MarketingSupportListGuestDownloadRun)).toHaveLength(0)
    expect(
      guestAudits.filter((row) => row.action === 'marketing_support_list.download'),
    ).toHaveLength(downloadsBefore)
    const dup = await browser
      .get('/guest/marketing/csv')
      .query({ grantSlug: GRANT, runSlug: [R2, R2] })
      .expect(200)
    expect(dup.text).toBe('patient.given_name\r\nGrace\r\n')
    expect(tables.get(MarketingSupportListGuestDownload)).toHaveLength(1)
  })

  it('QVR-155-AC5 and AC6 keep download flags on this recipient only', async () => {
    const members = [
      namedMember({ id: 31, slug: 'memberslugaaaaaaaaaaaa', patientId: 1, firstAddedRunId: 11 }),
      namedMember({ id: 34, slug: 'memberslugdddddddddddd', patientId: 4, firstAddedRunId: null }),
      namedMember({ id: 36, slug: 'memberslugffffffffffff', patientId: 6, firstAddedRunId: 14 }),
    ]
    const invite1 = grant({ memberSlugsJson: ['memberslugaaaaaaaaaaaa', 'memberslugdddddddddddd'] })
    const invite2 = grant({
      id: 19,
      slug: 'grantslugbbbbbbbbbbbbbb',
      memberSlugsJson: members.map((row) => row.slug),
    })
    const other = grant({
      id: 20,
      slug: 'grantslugcccccccccccccc',
      recipientEmail: 'b@example.com',
      memberSlugsJson: ['memberslugffffffffffff'],
    })
    const fresh = grant({
      id: 21,
      slug: 'grantslugdddddddddddddd',
      recipientEmail: 'c@example.com',
      memberSlugsJson: members.map((row) => row.slug),
    })
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: members,
      patients: [namedPatient(1, 'Ada'), namedPatient(4, 'Bea'), namedPatient(6, 'Nia')],
      grants: [invite1, invite2, other, fresh],
      runs: [
        runRow(11, R1, '2026-11-01T00:00:00.000Z'),
        runRow(14, R4, '2026-11-04T00:00:00.000Z'),
      ],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const first = await verifiedAgent(dataSource, GRANT)
    await first.get('/guest/marketing/csv').query({ grantSlug: GRANT }).expect(200)
    const second = await verifiedAgent(dataSource, 'grantslugbbbbbbbbbbbbbb')
    const body = await second
      .get('/guest/marketing/runs')
      .query({ grantSlug: 'grantslugbbbbbbbbbbbbbb' })
    expect(body.status).toBe(200)
    const bySlug = new Map(
      (body.body.runs as Array<{ runSlug: string; downloadedByYou: boolean }>).map((row) => [
        row.runSlug,
        row,
      ]),
    )
    expect(bySlug.get(R1)?.downloadedByYou).toBe(true)
    expect(bySlug.get(R4)?.downloadedByYou).toBe(false)
    expect(body.body.earlierItems.downloadedByYou).toBe(true)
    expect(body.body.lastDownloadedAt).toEqual(expect.any(String))
    expect(JSON.stringify(body.body)).not.toContain('downloaded by anyone')
    const untouched = await verifiedAgent(dataSource, 'grantslugdddddddddddddd')
    const none = await untouched
      .get('/guest/marketing/runs')
      .query({ grantSlug: 'grantslugdddddddddddddd' })
      .expect(200)
    expect(none.body.lastDownloadedAt).toBeNull()
    expect(
      none.body.runs.every((row: { downloadedByYou: boolean }) => row.downloadedByYou === false),
    ).toBe(true)
    const stranger = await verifiedAgent(dataSource, 'grantslugcccccccccccccc')
    await stranger
      .get('/guest/marketing/csv')
      .query({ grantSlug: 'grantslugcccccccccccccc' })
      .expect(200)
    const still = await second
      .get('/guest/marketing/runs')
      .query({ grantSlug: 'grantslugbbbbbbbbbbbbbb' })
      .expect(200)
    expect(
      still.body.runs.find((row: { runSlug: string }) => row.runSlug === R4).downloadedByYou,
    ).toBe(false)
    await second
      .get('/guest/marketing/csv')
      .query({ grantSlug: 'grantslugbbbbbbbbbbbbbb' })
      .expect(200)
    const marked = await second
      .get('/guest/marketing/runs')
      .query({ grantSlug: 'grantslugbbbbbbbbbbbbbb' })
      .expect(200)
    expect(marked.body.runs.every((row: { downloadedByYou: boolean }) => row.downloadedByYou)).toBe(
      true,
    )
    expect(marked.body.earlierItems.downloadedByYou).toBe(true)
  })

  it('QVR-155-AC7 writes one history row per download and keeps the first downloadedAt', async () => {
    const member = namedMember({ id: 31, firstAddedRunId: 11 })
    const row = grant()
    const { dataSource, tables } = fakeDb({
      lists: [listRow()],
      memberships: [member],
      patients: [patientRow()],
      grants: [row],
      runs: [runRow(11, R1, '2026-11-01T00:00:00.000Z')],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    await browser.get('/guest/marketing/csv').query({ grantSlug: GRANT }).expect(200)
    const firstAt = (tables.get(MarketingSupportListDownloadGrant)![0] as Row).downloadedAt
    await browser.get('/guest/marketing/csv').query({ grantSlug: GRANT, runSlug: R1 }).expect(200)
    const downloads = tables.get(MarketingSupportListGuestDownload)!
    expect(downloads).toHaveLength(2)
    expect(downloads.map((item) => item.mode)).toEqual(['full', 'runs'])
    expect(tables.get(MarketingSupportListGuestDownloadRun)).toHaveLength(2)
    expect((tables.get(MarketingSupportListDownloadGrant)![0] as Row).downloadedAt).toBe(firstAt)
    const deliveries = tables.get(MarketingSupportListDelivery)!
    expect(deliveries.map((item) => item.kind)).toEqual(['otp', 'otp'])
    expect(deliveries.map((item) => item.rowCount)).toEqual([1, 1])
  })

  it('QVR-155-AC8 rolls back history, activation, delivery, and audit together', async () => {
    async function attempt(flag: 'throwOnDownloadSave' | 'throwOnAuditInsert') {
      const member = namedMember({ id: 31, firstAddedRunId: 11 })
      const row = grant()
      const { dataSource, tables } = fakeDb({
        lists: [listRow()],
        memberships: [member],
        patients: [patientRow()],
        grants: [row],
        runs: [runRow(11, R1, '2026-11-01T00:00:00.000Z')],
        featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
        [flag]: true,
      })
      const browser = await verifiedAgent(dataSource)
      const downloadsBefore = guestAudits.filter(
        (item) => item.action === 'marketing_support_list.download',
      ).length
      const res = await browser.get('/guest/marketing/csv').query({ grantSlug: GRANT, runSlug: R1 })
      expect(res.status).toBe(500)
      expect((tables.get(MarketingSupportListMembership)![0] as Row).activatedAt).toBeNull()
      expect((tables.get(MarketingSupportListDownloadGrant)![0] as Row).downloadedAt).toBeNull()
      expect(tables.get(MarketingSupportListDelivery)).toHaveLength(0)
      expect(tables.get(MarketingSupportListGuestDownload)).toHaveLength(0)
      expect(tables.get(MarketingSupportListGuestDownloadRun)).toHaveLength(0)
      expect(tables.get(AuditLog)).toHaveLength(0)
      expect(
        guestAudits.filter((item) => item.action === 'marketing_support_list.download'),
      ).toHaveLength(downloadsBefore)
    }
    await attempt('throwOnDownloadSave')
    await attempt('throwOnAuditInsert')
  })

  it('QVR-155-AC9 lists 51 snapshot runs', async () => {
    const runs = Array.from({ length: 51 }, (_, index) =>
      runRow(
        200 + index,
        `q${String(index).padStart(4, '0')}`,
        `2026-01-01T00:00:${String(index % 60).padStart(2, '0')}.000Z`,
      ),
    )
    const members = runs.map((run, index) =>
      namedMember({
        id: 400 + index,
        slug: `m${String(index).padStart(4, '0')}slugaaaaaaaaaa`,
        patientId: 1,
        firstAddedRunId: run.id,
      }),
    )
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: members,
      grants: [grant({ memberSlugsJson: members.map((row) => String(row.slug)) })],
      runs,
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    const res = await browser.get('/guest/marketing/runs').query({ grantSlug: GRANT }).expect(200)
    expect(res.body.runs).toHaveLength(51)
  })

  it('QVR-155-AC12 refuses a revoked or flag-off invite after verify', async () => {
    const row = grant()
    const feature = { orgId: 7, featureKey: 'marketing.support_lists', enabled: true }
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: [namedMember({ id: 31, firstAddedRunId: 11 })],
      patients: [patientRow()],
      grants: [row],
      runs: [runRow(11, R1, '2026-11-01T00:00:00.000Z')],
      featureGrants: [feature],
    })
    const browser = await verifiedAgent(dataSource)
    row.revokedAt = new Date()
    expectInvalidLink(await browser.get('/guest/marketing/runs').query({ grantSlug: GRANT }))
    expectInvalidLink(await browser.get('/guest/marketing/csv').query({ grantSlug: GRANT }))
    row.revokedAt = null
    feature.enabled = false
    expectInvalidLink(await browser.get('/guest/marketing/runs').query({ grantSlug: GRANT }))
    expectInvalidLink(await browser.get('/guest/marketing/csv').query({ grantSlug: GRANT }))
  })

  it('QVR-155-AC14 stores only the download audit keys', async () => {
    const member = namedMember({ id: 31, slug: MEMBER_SLUG, firstAddedRunId: 11 })
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: [member],
      patients: [patientRow()],
      grants: [grant({ recipientEmail: 'a@example.com' })],
      runs: [runRow(11, R1, '2026-11-01T00:00:00.000Z')],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    const before = guestAudits.length
    await browser.get('/guest/marketing/runs').query({ grantSlug: GRANT }).expect(200)
    expect(guestAudits).toHaveLength(before)
    await browser
      .get('/guest/marketing/csv')
      .set('X-Request-Id', 'req-155')
      .query({ grantSlug: GRANT })
      .expect(200)
    const download = guestAudits
      .filter((row) => row.action === 'marketing_support_list.download')
      .at(-1)
    const details = download?.details as Record<string, unknown>
    expect(Object.keys(details).sort()).toEqual([
      'grantSlug',
      'includesEarlierItems',
      'maskedEmail',
      'mode',
      'requestId',
      'rowCount',
      'runSlugs',
    ])
    expect(details.requestId).toBe('req-155')
    expect(details.mode).toBe('full')
    expect(details.runSlugs).toEqual([R1])
    expect(details.rowCount).toBe(1)
    const leaked = JSON.stringify(details)
    for (const secret of ['Ada', MEMBER_SLUG, 'a@example.com']) {
      expect(leaked).not.toContain(secret)
    }
  })

  it('QVR-155-AC15 returns a header-only CSV for a deactivated snapshot run', async () => {
    const member = namedMember({ id: 31, slug: MEMBER_SLUG, firstAddedRunId: 11 })
    const { dataSource, tables } = fakeDb({
      lists: [listRow()],
      memberships: [member],
      patients: [patientRow()],
      grants: [grant()],
      runs: [runRow(11, R1, '2026-11-01T00:00:00.000Z')],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    member.deactivatedAt = new Date('2026-11-08T00:00:00.000Z')
    const listed = await browser
      .get('/guest/marketing/runs')
      .query({ grantSlug: GRANT })
      .expect(200)
    expect(listed.body.runs).toEqual([])
    const res = await browser
      .get('/guest/marketing/csv')
      .query({ grantSlug: GRANT, runSlug: R1 })
      .expect(200)
    expect(res.text).toBe('patient.given_name\r\n')
    expect(tables.get(MarketingSupportListGuestDownload)).toHaveLength(1)
    expect(tables.get(MarketingSupportListGuestDownloadRun)).toHaveLength(1)
    const details = guestAudits
      .filter((row) => row.action === 'marketing_support_list.download')
      .at(-1)?.details as { rowCount: number }
    expect(details.rowCount).toBe(0)
  })

  it('QVR-155 orders equal evaluation times by run id and ignores a null email', async () => {
    const members = [
      namedMember({ id: 31, slug: 'memberslugaaaaaaaaaaaa', patientId: 1, firstAddedRunId: 11 }),
      namedMember({ id: 32, slug: 'memberslugbbbbbbbbbbbb', patientId: 2, firstAddedRunId: 12 }),
    ]
    const row = grant({ memberSlugsJson: members.map((item) => String(item.slug)) })
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: members,
      grants: [row],
      runs: [
        runRow(11, R1, '2026-11-02T00:00:00.000Z'),
        runRow(12, R2, '2026-11-02T00:00:00.000Z'),
      ],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    row.recipientEmail = null
    const res = await browser.get('/guest/marketing/runs').query({ grantSlug: GRANT }).expect(200)
    expect(res.body.runs.map((item: { runSlug: string }) => item.runSlug)).toEqual([R2, R1])
    expect(res.body.lastDownloadedAt).toBeNull()
    expect(
      res.body.runs.every((item: { downloadedByYou: boolean }) => item.downloadedByYou === false),
    ).toBe(true)
  })

  it('QVR-155 returns 401 when the locked grant slug does not match the session', async () => {
    const row = grant()
    const { dataSource, tables } = fakeDb({
      lists: [listRow()],
      memberships: [namedMember({ id: 31, firstAddedRunId: 11 })],
      patients: [patientRow()],
      grants: [row],
      runs: [runRow(11, R1, '2026-11-01T00:00:00.000Z')],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const browser = await verifiedAgent(dataSource)
    row.slug = 'grantslugzzzzzzzzzzzz'
    const runs = await browser.get('/guest/marketing/runs').query({ grantSlug: GRANT })
    expect(runs.status).toBe(401)
    expect(runs.body.title).toBe('Guest session required')
    const csv = await browser.get('/guest/marketing/csv').query({ grantSlug: GRANT })
    expect(csv.status).toBe(401)
    expect(csv.body.title).toBe('Guest session required')
    expect(tables.get(MarketingSupportListGuestDownload)).toHaveLength(0)
    tables.get(MarketingSupportListDownloadGrant)!.splice(0, 1)
    const missing = await browser.get('/guest/marketing/runs').query({ grantSlug: GRANT })
    expectInvalidLink(missing)
  })
})

describe('staff marketing invite guards', () => {
  const staffAudits: Array<Record<string, unknown>> = []

  function grantFeature(on: boolean) {
    mockResolve.mockResolvedValue(
      on
        ? {
            features: ['marketing.support_lists'],
            decisions: { 'marketing.support_lists': { granted: true, visible: true } },
          }
        : { features: [], decisions: {} },
    )
  }

  function staffApp(dataSource: DataSource, canAccessPhi: boolean) {
    staffAudits.length = 0
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({ userId: 3, orgId: 7, effectiveOrgId: 7, canAccessPhi })
      req.audit = {
        log: async (event: Record<string, unknown>) => {
          staffAudits.push(event)
        },
      } as never
      next()
    })
    app.use('/api/marketing', createMarketingRouter(dataSource, encrypted))
    return app
  }

  it('returns 403 and sends no mail without the feature', async () => {
    grantFeature(false)
    const invite = vi.spyOn(workflowEmailService, 'sendMarketingCsvInvite').mockResolvedValue()
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: [memberRow()],
    })
    await request(staffApp(dataSource, true))
      .post(`/api/marketing/support-lists/${LIST_SLUG}/downloads`)
      .send({ emails: ['a@example.com'] })
      .expect(403)
    expect(invite).not.toHaveBeenCalled()
  })

  it('returns 403 and sends no mail when canAccessPhi is false', async () => {
    grantFeature(true)
    const invite = vi.spyOn(workflowEmailService, 'sendMarketingCsvInvite').mockResolvedValue()
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: [memberRow()],
    })
    await request(staffApp(dataSource, false))
      .post(`/api/marketing/support-lists/${LIST_SLUG}/downloads`)
      .send({ emails: ['a@example.com'] })
      .expect(403)
    expect(invite).not.toHaveBeenCalled()
  })

  it('names the staff membership csv and keeps that name out of the audit', async () => {
    grantFeature(true)
    const { dataSource } = fakeDb({
      lists: [listRow({ name: 'North Clinic Recall' })],
      memberships: [
        { ...memberRow(), firstAddedRunId: 11 },
        {
          ...memberRow(),
          id: 4,
          slug: 'memberslugbbbbbbbbbbbbbb',
          patientId: 2,
          firstAddedRunId: null,
        },
      ],
      patients: [patientRow(), { ...patientRow(), id: 2, givenName: 'Grace' }],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const res = await request(staffApp(dataSource, true))
      .get(`/api/marketing/support-lists/${LIST_SLUG}/membership.csv`)
      .expect(200)
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="north-clinic-recall_\d{4}-\d{2}-\d{2}\.csv"$/,
    )
    expect(res.text.split('\r\n')[0]).toBe('patient.given_name')
    expect(res.text).toContain('Ada')
    expect(res.text).toContain('Grace')
    expect(JSON.stringify(staffAudits)).not.toContain('North Clinic Recall')
  })

  it('returns 403 for membership csv when canAccessPhi is false', async () => {
    grantFeature(true)
    const { dataSource } = fakeDb({
      lists: [listRow({ name: 'North Clinic Recall' })],
      memberships: [memberRow()],
      patients: [patientRow()],
    })
    const res = await request(staffApp(dataSource, false))
      .get(`/api/marketing/support-lists/${LIST_SLUG}/membership.csv`)
      .expect(403)
    expect(res.text).not.toContain('North Clinic Recall')
    expect(res.text).not.toContain('Ada')
  })

  it('leaves actor_grant_id null on invite and revoke', async () => {
    grantFeature(true)
    vi.spyOn(workflowEmailService, 'sendMarketingCsvInvite').mockResolvedValue()
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: [memberRow()],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const app = staffApp(dataSource, true)
    const issued = await request(app)
      .post(`/api/marketing/support-lists/${LIST_SLUG}/downloads`)
      .send({ emails: ['a@example.com'] })
      .expect(201)
    const grantSlug = issued.body.items[0].slug as string
    await request(app)
      .post(`/api/marketing/support-lists/${LIST_SLUG}/downloads/${grantSlug}/revoke`)
      .expect(204)
    expect(staffAudits).toHaveLength(2)
    const principal = testPrincipal({ userId: 3, orgId: 7, effectiveOrgId: 7 })
    for (const event of staffAudits) {
      const row = buildAuditLogRowFromHttpRequest(
        { headers: {}, method: 'POST', originalUrl: '/api/marketing' } as never,
        event as never,
        principal,
      )
      expect(row.actorGrantId).toBeNull()
      expect(event).not.toHaveProperty('actorGrantId')
    }
  })
})

describe('scan ceiling', () => {
  it('writes no run and no hits when the org is over the ceiling', async () => {
    const patients = Array.from(
      { length: MARKETING_CANDIDATE_SCAN_CEILING + 1 },
      (_, i) => patientRow() && { ...patientRow(), id: i + 1 },
    )
    const runsSaved: Row[] = []
    const { dataSource, tables } = fakeDb({
      lists: [listRow()],
      patients,
      runsSaved,
    })
    const service = createMarketingSupportListService(dataSource, encrypted)
    await expect(service.run(7, LIST_SLUG, 1)).rejects.toBeInstanceOf(MarketingScanCeilingError)
    expect(runsSaved).toHaveLength(0)
    expect(tables.get(MarketingSupportListMembership)).toHaveLength(0)
  })
})

describe('QVR-155-AC10 run() first-added stamp', () => {
  it('sets firstAddedRunId on the insert and leaves it when a later run matches the same item', async () => {
    const { dataSource, tables } = fakeDb({
      lists: [
        listRow({
          criteriaJson: {
            version: 1,
            all: [{ type: 'appointment_status', status: 'completed' }],
          },
        }),
      ],
      patients: [patientRow()],
    })
    tables.get(CdrVisit)!.push({
      id: 10,
      slug: 'visitslugaaaaaaaaaaaaaa',
      orgId: 7,
      patientId: 1,
      status: 'completed',
      scheduledAt: new Date('2026-08-04T15:00:00.000Z'),
      endedAt: new Date('2026-08-04T16:00:00.000Z'),
      visitAnchorAt: new Date('2026-08-04T15:00:00.000Z'),
      deactivatedAt: null,
    })
    const service = createMarketingSupportListService(dataSource, encrypted)
    const first = await service.run(7, LIST_SLUG, 1)
    const members = tables.get(MarketingSupportListMembership) ?? []
    const runs = tables.get(MarketingSupportListRun) ?? []
    const firstRun = runs.find((row) => row.slug === first.run.slug)
    expect(members).toHaveLength(1)
    expect(typeof firstRun?.id).toBe('number')
    expect(members[0]?.firstAddedRunId).toBe(firstRun?.id)

    const second = await service.run(7, LIST_SLUG, 1)
    const secondRun = runs.find((row) => row.slug === second.run.slug)
    expect(runs.filter((row) => row.listId === 1)).toHaveLength(2)
    expect(members).toHaveLength(1)
    expect(secondRun?.id).not.toBe(firstRun?.id)
    expect(members[0]?.firstAddedRunId).toBe(firstRun?.id)
    expect(members[0]?.lastRunId).toBe(secondRun?.id)
  })
})
