import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { DataSource, FindManyOptions, ObjectLiteral } from 'typeorm'
import { FindOperator } from 'typeorm'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { CdrVisit } from '../../../entities/CdrVisit'
import { MarketingSupportList } from '../../../entities/MarketingSupportList'
import { MarketingSupportListDelivery } from '../../../entities/MarketingSupportListDelivery'
import { MarketingSupportListDownloadGrant } from '../../../entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListMembership } from '../../../entities/MarketingSupportListMembership'
import { MarketingSupportListRun } from '../../../entities/MarketingSupportListRun'
import { Org } from '../../../entities/Org'
import { OrgFeatureGrant } from '../../../entities/OrgFeatureGrant'
import type { EncryptedFieldService } from '../../crypto/EncryptedFieldService'
import { createMarketingHandoff, MarketingHandoffError } from '../marketingHandoff.js'
import { createMarketingSupportListService } from '../marketingSupportListService.js'
import { MARKETING_CANDIDATE_SCAN_CEILING, MarketingScanCeilingError } from '../loadCandidateGraphs.js'

type Row = Record<string, unknown>

function operatorType(value: FindOperator<unknown>): string {
  return value.type
}

function matchesClause(expected: unknown, actual: unknown): boolean {
  if (expected instanceof FindOperator) {
    if (operatorType(expected) === 'isNull') return actual == null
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

function fakeDb(seed: {
  lists?: Row[]
  memberships?: Row[]
  patients?: Row[]
  grants?: Row[]
  orgs?: Row[]
  featureGrants?: Row[]
  runsSaved?: Row[]
}) {
  const tables = new Map<unknown, Row[]>([
    [MarketingSupportList, seed.lists ?? []],
    [MarketingSupportListMembership, seed.memberships ?? []],
    [MarketingSupportListDelivery, []],
    [MarketingSupportListDownloadGrant, seed.grants ?? []],
    [MarketingSupportListRun, []],
    [CdrPatient, seed.patients ?? []],
    [CdrVisit, []],
    [CdrPatientDevice, []],
    [CdrLineItem, []],
    [Org, seed.orgs ?? [{ id: 7, deactivatedAt: null }]],
    [OrgFeatureGrant, seed.featureGrants ?? []],
  ])
  const repo = (entity: unknown) => {
    const rows = tables.get(entity)
    if (rows == null) throw new Error(`Unexpected repository: ${String(entity)}`)
    return {
      find: async (options?: FindManyOptions<ObjectLiteral>) => applyFind(rows, options),
      findOne: async (options?: FindManyOptions<ObjectLiteral>) => applyFind(rows, options)[0] ?? null,
      count: async (options?: FindManyOptions<ObjectLiteral>) => applyFind(rows, options).length,
      create: (row: Row) => ({ ...row }),
      save: async (row: Row) => {
        if (entity === MarketingSupportListRun) seed.runsSaved?.push(row)
        const existing = rows.find((item) => item.id != null && item.id === row.id)
        if (existing != null) Object.assign(existing, row)
        else rows.push(row)
        return row
      },
    }
  }
  const rowLocks = new Map<string, Promise<void>>()
  const dataSource = {
    getRepository: repo,
    transaction: async (fn: (manager: unknown) => Promise<unknown>) => {
      const releases: Array<() => void> = []
      try {
        return await fn({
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
            const bucket =
              'tokenHash' in row
                ? tables.get(MarketingSupportListDownloadGrant)!
                : 'kind' in row
                  ? tables.get(MarketingSupportListDelivery)!
                  : tables.get(MarketingSupportListMembership)!
            const existing = bucket.find((item) => item.id != null && item.id === row.id)
            if (existing != null) Object.assign(existing, row)
            else bucket.push(row)
            return row
          },
        })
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
    const timeoutResult = await createMarketingHandoff(timeoutDb.dataSource, encrypted).sendWebhook({
      orgId: 7,
      slug: LIST_SLUG,
      partnerFetch: async () => {
        timeouts += 1
        throw new Error('webhook_timeout')
      },
    })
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

describe('one-time download redeem', () => {
  const token = 'a'.repeat(32)
  const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex')

  function grant(overrides: Row = {}): Row {
    return {
      id: 9,
      slug: 'grantslugaaaaaaaaaaaaaa',
      orgId: 7,
      listId: 1,
      tokenHash,
      expiresAt: new Date(Date.now() + 60_000),
      redeemedAt: null,
      revokedAt: null,
      memberSlugsJson: [MEMBER_SLUG],
      columnKeysJson: ['patient.given_name'],
      ...overrides,
    }
  }

  function harness(overrides: { grant?: Row; feature?: boolean; list?: Row } = {}) {
    return fakeDb({
      lists: [overrides.list ?? listRow()],
      memberships: [memberRow()],
      patients: [patientRow()],
      grants: [overrides.grant ?? grant()],
      featureGrants: overrides.feature === false ? [] : [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
  }

  it('returns the file once and refuses a replay', async () => {
    const { dataSource } = harness()
    const handoff = createMarketingHandoff(dataSource, encrypted)
    const first = await handoff.redeemDownload(token)
    expect(first.csv).toContain('Ada')
    await expect(handoff.redeemDownload(token)).rejects.toMatchObject({ code: 'replay' })
  })

  it('refuses an expired, revoked, or flag-off grant', async () => {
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
    await expect(expired.redeemDownload(token)).rejects.toBeInstanceOf(MarketingHandoffError)
    await expect(expired.redeemDownload(token)).rejects.toMatchObject({ code: 'expired' })
    await expect(revoked.redeemDownload(token)).rejects.toMatchObject({ code: 'revoked' })
    await expect(flagged.redeemDownload(token)).rejects.toMatchObject({ code: 'flag_off' })
    await expect(paused.redeemDownload(token)).rejects.toMatchObject({ code: 'paused' })
  })

  it('does not spend the grant when a snapshot patient is missing', async () => {
    const row = grant()
    const { dataSource } = fakeDb({
      lists: [listRow()],
      memberships: [memberRow()],
      patients: [],
      grants: [row],
      featureGrants: [{ orgId: 7, featureKey: 'marketing.support_lists', enabled: true }],
    })
    const handoff = createMarketingHandoff(dataSource, encrypted)
    await expect(handoff.redeemDownload(token)).rejects.toMatchObject({ code: 'incomplete' })
    expect(row.redeemedAt).toBeNull()
  })

  it('returns the file to only one of two overlapping redeems holding the row lock', async () => {
    const { dataSource } = harness()
    const handoff = createMarketingHandoff(dataSource, encrypted)
    const results = await Promise.allSettled([
      handoff.redeemDownload(token),
      handoff.redeemDownload(token),
    ])
    const fulfilled = results.filter((result) => result.status === 'fulfilled')
    expect(fulfilled).toHaveLength(1)
  })
})

describe('scan ceiling', () => {
  it('writes no run and no hits when the org is over the ceiling', async () => {
    const patients = Array.from({ length: MARKETING_CANDIDATE_SCAN_CEILING + 1 }, (_, i) =>
      patientRow() && { ...patientRow(), id: i + 1 },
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
