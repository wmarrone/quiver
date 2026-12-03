import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { NoahEsConnection } from '../../../entities/NoahEsConnection'
import { NoahEsEvent, type NoahEsEventStatus } from '../../../entities/NoahEsEvent'
import { Org } from '../../../entities/Org'
import { isAcceptingNewIngest } from '../../cdr/ingestRunRegistry'
import { acquireOrgIngestLease } from '../../cdr/orgIngestLease'
import {
  backOffNoahEsForbiddenBreaker,
  emptyNoahEsBreakerTally,
  noahEsBreakerAvailableAt,
  noahEsForbiddenBreakerTripped,
  noteNoahEsEventFetch,
  type NoahEsFetchClass,
} from '../noahEsForbiddenBreaker'
import { runNoahEsEventPass, type NoahEsEventReadClient } from '../noahEsEventDrain'

vi.mock('../../cdr/orgIngestLease', async () => {
  const actual = await vi.importActual('../../cdr/orgIngestLease')
  return {
    ...actual,
    acquireOrgIngestLease: vi.fn(async () => ({ ok: true })),
    releaseOrgIngestLease: vi.fn(async () => undefined),
    renewOrgIngestLease: vi.fn(async () => undefined),
  }
})

vi.mock('../../cdr/ingestRunRegistry', () => ({
  isAcceptingNewIngest: vi.fn(() => true),
  registerInFlightIngest: vi.fn(),
  unregisterInFlightIngest: vi.fn(),
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn(async () => undefined),
}))

const settings = {
  claimBatch: 25,
  collapseThreshold: 200,
  eventCap: 2,
  collapseCap: 1,
}

const base = 'https://api.qa.eu.noah-es.com'

type StoredEvent = NoahEsEvent & { availableAt: Date }

function actionHref(actionId: string): string {
  return `${base}/tenant-a/api/Patients/p1/s1/action/${actionId}`
}

function compareEventIds(left: string, right: string): number {
  const leftNumber = Number(left)
  const rightNumber = Number(right)
  if (Number.isSafeInteger(leftNumber) && Number.isSafeInteger(rightNumber)) {
    return leftNumber - rightNumber
  }
  return left < right ? -1 : left > right ? 1 : 0
}

function storedEvent(id: string, actionId: string, availableAt: Date): StoredEvent {
  return Object.assign(new NoahEsEvent(), {
    id,
    connectionId: 7,
    notificationEventId: `evt-${id}`,
    eventType: 'ActionCreated',
    status: 'pending',
    attempt: 0,
    availableAt,
    href: actionHref(actionId),
    resourceId: actionId,
    correlationId: null,
    tenantId: 'tenant-a',
  })
}

function passHarness(events: StoredEvent[], clock: { at: Date }, claimBatch = settings.claimBatch) {
  let claimedIds: string[] = []
  let runRecord: CdrIngestionRun | null = null
  const passSettings = { ...settings, claimBatch }
  const backoff: Date[] = []
  const sql: string[] = []
  vi.mocked(isAcceptingNewIngest).mockReturnValue(true)
  vi.mocked(acquireOrgIngestLease).mockResolvedValue({ ok: true } as never)
  const repos = new Map<unknown, Record<string, unknown>>()
  repos.set(NoahEsConnection, {
    findOne: async () =>
      Object.assign(new NoahEsConnection(), {
        id: 7,
        slug: 'conn-slug',
        orgId: 4,
        tenantId: 'tenant-a',
        apiBaseUrl: base,
        operatorStatus: 'connected_full',
      }),
  })
  repos.set(Org, {
    findOne: async () => Object.assign(new Org(), { id: 4, slug: 'practice' }),
  })
  repos.set(NoahEsEvent, {
    update: async (
      criteria: { id?: { value?: readonly string[] }; status?: string },
      patch: Partial<StoredEvent>,
    ) => {
      const ids = criteria.id?.value?.map(String) ?? []
      for (const id of ids) {
        const row = events.find((item) => item.id === id)
        if (row == null || row.status !== 'pending') continue
        if (criteria.status != null && row.status !== criteria.status) continue
        row.status = patch.status ?? 'running'
        row.claimedBy = patch.claimedBy ?? null
        row.runId = patch.runId ?? null
      }
    },
    find: async () => events.filter((row) => claimedIds.includes(row.id)),
  })
  repos.set(CdrIngestionRun, {
    create: (row: object) => Object.assign(new CdrIngestionRun(), { id: 'run-1', ...row }),
    save: async (row: CdrIngestionRun) => {
      runRecord = row
      return row
    },
    update: async () => undefined,
  })
  const dataSource = {
    getRepository: (entity: unknown) => repos.get(entity),
    query: async (text: string, params: unknown[] = []) => {
      sql.push(text)
      if (text.includes('COUNT(*)')) {
        const dueAt = params[1] as Date
        const n = events.filter(
          (row) => row.status === 'pending' && row.availableAt.getTime() <= dueAt.getTime(),
        ).length
        return [{ n }]
      }
      if (text.includes('SELECT id FROM noah_es_event') && text.includes('FOR UPDATE')) {
        const dueAt = params[1] as Date
        const limit = Number(/LIMIT\s+(\d+)/i.exec(text)?.[1] ?? '0')
        const due = events
          .filter((row) => row.status === 'pending' && row.availableAt.getTime() <= dueAt.getTime())
          .sort((left, right) => compareEventIds(left.id, right.id))
        const claimed = due.slice(0, limit)
        claimedIds = claimed.map((row) => row.id)
        return claimed.map((row) => ({ id: row.id }))
      }
      if (text.includes('finished_at = ?')) {
        const row = events.find((item) => item.id === String(params[5]))
        if (
          row != null &&
          row.status === 'running' &&
          row.claimedBy === params[6] &&
          row.runId === params[7]
        ) {
          row.status = String(params[0]) as NoahEsEventStatus
          row.outcome = params[1] == null ? null : String(params[1])
          row.lastError = params[2] == null ? null : String(params[2])
        }
        return []
      }
      if (text.includes('CURRENT_TIMESTAMP')) {
        for (const row of events) {
          if (row.status === 'running') {
            row.status = 'pending'
            row.availableAt = new Date(0)
          }
        }
        return []
      }
      if (
        text.includes("status = 'pending'") &&
        text.includes('available_at = ?') &&
        !text.includes('attempt')
      ) {
        const availableAt = params[0] as Date
        backoff.push(availableAt)
        for (const row of events) {
          if (row.status === 'running' && row.claimedBy === params[2] && row.runId === params[3]) {
            row.status = 'pending'
            row.availableAt = availableAt
            row.claimedBy = null
            row.runId = null
          }
        }
        return []
      }
      return []
    },
    transaction: async (fn: (manager: unknown) => Promise<unknown>) => fn(dataSource),
  }
  const fetchEventResource = vi.fn(async (url: string) => {
    if (url.includes('/action/other')) return { kind: 'rejected' as const }
    return { kind: 'forbidden' as const }
  })
  const now = () => new Date(clock.at.getTime())
  return {
    events,
    backoff,
    sql,
    fetchEventResource,
    get runRecord() {
      return runRecord
    },
    run: () =>
      runNoahEsEventPass({
        dataSource: dataSource as unknown as DataSource,
        holder: 'work-queue-test',
        connectionSlug: 'conn-slug',
        settings: passSettings,
        api: { fetchEventResource } as NoahEsEventReadClient,
        harvest: { persistPatient: vi.fn(), runCollapse: vi.fn() } as never,
        connections: {
          readGrantForHarvest: vi.fn(async () => ({
            connected: true,
            operatorStatus: 'connected_full' as const,
            grantedDataTypeCodes: [1],
          })),
          readSavedGrant: vi.fn(async () => ({
            connected: true,
            operatorStatus: 'connected_full' as const,
            grantedDataTypeCodes: [1],
          })),
        } as never,
        now,
      }),
  }
}

describe('noahEsForbiddenBreaker', () => {
  it('trips on five in a row and on more than half of ten, not on five of ten', () => {
    let tally = emptyNoahEsBreakerTally()
    for (let n = 0; n < 4; n += 1) {
      tally = noteNoahEsEventFetch(tally, 'forbidden')
      expect(noahEsForbiddenBreakerTripped(tally)).toBe(false)
    }
    tally = noteNoahEsEventFetch(tally, 'forbidden')
    expect(noahEsForbiddenBreakerTripped(tally)).toBe(true)

    const half: NoahEsFetchClass[] = [
      'forbidden',
      'other',
      'forbidden',
      'other',
      'forbidden',
      'other',
      'forbidden',
      'other',
      'forbidden',
      'other',
    ]
    tally = emptyNoahEsBreakerTally()
    for (const sample of half) {
      tally = noteNoahEsEventFetch(tally, sample)
      expect(noahEsForbiddenBreakerTripped(tally)).toBe(false)
    }
    const six: NoahEsFetchClass[] = [
      'forbidden',
      'other',
      'forbidden',
      'other',
      'forbidden',
      'other',
      'forbidden',
      'other',
      'forbidden',
      'forbidden',
    ]
    tally = emptyNoahEsBreakerTally()
    for (const sample of six.slice(0, 9)) {
      tally = noteNoahEsEventFetch(tally, sample)
      expect(noahEsForbiddenBreakerTripped(tally)).toBe(false)
    }
    tally = noteNoahEsEventFetch(tally, 'forbidden')
    expect(tally.consecutive).toBeLessThan(5)
    expect(noahEsForbiddenBreakerTripped(tally)).toBe(true)
    const now = new Date('2026-06-01T00:00:00.000Z')
    const available = noahEsBreakerAvailableAt(now)
    expect(available.getTime() - now.getTime()).toBe(60_000)
    expect(now.getTime() + 59_999).toBeLessThan(available.getTime())
  })

  it('backs running rows off from the helper without bumping attempt', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const sql: Array<{ text: string; params: unknown[] }> = []
    const now = new Date('2026-06-01T00:00:00.000Z')
    await backOffNoahEsForbiddenBreaker(
      {
        query: async (text: string, params?: unknown[]) => {
          sql.push({ text, params: params ?? [] })
          return []
        },
      } as unknown as DataSource,
      {
        connectionId: 7,
        claimedBy: 'holder',
        runId: 'run-1',
        now,
        tally: { counted: 5, forbidden: 5, consecutive: 5 },
      },
    )
    expect(sql).toHaveLength(1)
    expect(sql[0]?.text).toContain("status = 'pending'")
    expect(sql[0]?.text).toContain('available_at = ?')
    expect(sql[0]?.text).not.toContain('attempt')
    expect(sql[0]?.params[0]).toEqual(new Date(now.getTime() + 60_000))
    expect(sql[0]?.params.slice(1)).toEqual([7, 'holder', 'run-1'])
    const line = error.mock.calls.map((call) => String(call[0])).join('\n')
    expect(line).toContain('counted=5')
    expect(line).toContain('forbidden=5')
    expect(line).not.toContain('run-1')
    const drain = readFileSync(path.join(__dirname, '../noahEsEventDrain.ts'), 'utf8')
    expect(drain).toContain('backOffNoahEsForbiddenBreaker')
    expect(drain).not.toContain('[noah-es] event fetch forbidden breaker')
    error.mockRestore()
  })
})

describe('runNoahEsEventPass forbidden breaker', () => {
  const start = new Date('2026-06-01T00:00:00.000Z')

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('ends five rows that share one URL as forbidden_breaker before a sixth fetch', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const clock = { at: start }
    const events = [
      ...[1, 2, 3, 4, 5].map((n) => storedEvent(String(n), 'shared', start)),
      storedEvent('6', 'later', start),
    ]
    const pass = passHarness(events, clock)
    const result = await pass.run()
    expect(result.outcome).toBe('forbidden_breaker')
    expect(pass.fetchEventResource).toHaveBeenCalledTimes(1)
    expect(
      events.slice(0, 5).every((row) => row.status === 'failed' && row.outcome === 'forbidden'),
    ).toBe(true)
    expect(events[5]?.status).toBe('pending')
    expect(events[5]?.attempt).toBe(0)
    expect(events[5]?.availableAt.getTime()).toBe(start.getTime() + 60_000)
    const line = error.mock.calls.map((call) => call.map(String).join(' ')).join('\n')
    expect(line).toContain('[noah-es] event fetch forbidden breaker')
    expect(line).toContain('counted=5')
    expect(line).toContain('forbidden=5')
    expect(line).not.toContain(base)
    expect(line).not.toContain('evt-')
    error.mockRestore()
  })

  it('does not trip on five of ten forbidden rows when they are not in a row', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const pattern = ['f', 'o', 'f', 'o', 'f', 'o', 'f', 'o', 'f', 'o']
    const events = pattern.map((kind, index) =>
      storedEvent(String(index + 1), kind === 'f' ? `forbid-${index}` : `other-${index}`, start),
    )
    const result = await passHarness(events, { at: start }).run()
    expect(result.outcome).not.toBe('forbidden_breaker')
    expect(error.mock.calls.some((call) => String(call[0]).includes('forbidden breaker'))).toBe(
      false,
    )
    error.mockRestore()
  })

  it('trips on six of ten forbidden rows when they are not in a row', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const pattern = ['f', 'o', 'f', 'o', 'f', 'o', 'f', 'o', 'f', 'f', 'o']
    const events = pattern.map((kind, index) =>
      storedEvent(String(index + 1), kind === 'f' ? `forbid-${index}` : `other-${index}`, start),
    )
    const pass = passHarness(events, { at: start })
    const result = await pass.run()
    expect(result.outcome).toBe('forbidden_breaker')
    expect(pass.fetchEventResource).toHaveBeenCalledTimes(10)
    expect(
      pass.fetchEventResource.mock.calls.some((call) => String(call[0]).includes('other-10')),
    ).toBe(false)
    const line = error.mock.calls.map((call) => String(call[0])).join('\n')
    expect(line).toContain('counted=10')
    expect(line).toContain('forbidden=6')
    expect(line).not.toContain(base)
    error.mockRestore()
  })

  it('does not claim backed-off rows until deps.now has advanced 60 seconds', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const clock = { at: new Date(start.getTime()) }
    const events = [
      ...[1, 2, 3, 4, 5].map((n) => storedEvent(String(n), 'shared', start)),
      storedEvent('6', 'later', start),
    ]
    const pass = passHarness(events, clock)
    expect((await pass.run()).outcome).toBe('forbidden_breaker')
    expect(events[5]?.availableAt.getTime()).toBe(start.getTime() + 60_000)
    pass.fetchEventResource.mockClear()
    clock.at = new Date(start.getTime() + 59_999)
    const early = await pass.run()
    expect(early.outcome).not.toBe('forbidden_breaker')
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
    expect(events[5]?.status).toBe('pending')
    clock.at = new Date(start.getTime() + 60_000)
    await pass.run()
    expect(pass.fetchEventResource).toHaveBeenCalled()
    error.mockRestore()
  })

  it('records forbidden on the ingestion run', async () => {
    const events = [1, 2, 3, 4, 5].map((n) => storedEvent(String(n), 'shared', start))
    const pass = passHarness(events, { at: start })
    const result = await pass.run()
    expect(result.outcome).toBe('forbidden_breaker')
    expect(pass.runRecord?.status).toBe('forbidden')
  })

  it('trips on the fifth fetch when eight forbidden rows straddle a claim batch of four', async () => {
    const events = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => storedEvent(String(n), `forbid-${n}`, start))
    const pass = passHarness(events, { at: start }, 4)
    const result = await pass.run()
    expect(result.outcome).toBe('forbidden_breaker')
    expect(pass.fetchEventResource).toHaveBeenCalledTimes(5)
    expect(
      events.slice(0, 5).every((row) => row.status === 'failed' && row.outcome === 'forbidden'),
    ).toBe(true)
    expect(
      events
        .slice(5)
        .every(
          (row) =>
            row.status === 'pending' &&
            row.attempt === 0 &&
            row.availableAt.getTime() === start.getTime() + 60_000,
        ),
    ).toBe(true)
  })
})
