import type { DataSource } from 'typeorm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SunoClient,
  SunoRateLimitError,
  SunoServerError,
} from '../../../cdr/adapters/suno/SunoClient'
import { AuditLog } from '../../../entities/AuditLog'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { Org } from '../../../entities/Org'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import { CdrHarvestService } from '../CdrHarvestService'
import {
  finalizeBudgetAbortedHarvest,
  HarvestBudgetAbortedError,
  isHarvestAbortError,
  throwIfHarvestSignalAborted,
} from '../harvestAbortOutcome'
import { harvestKindErrorFromException } from '../harvestKindError'
import { LostOrgIngestLeaseError } from '../orgIngestLease'
import { runVisitWindowPullForOrg } from '../visitWindow/visitWindowOrgPull'

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function makeFakeHarvestDataSource(opts: { org: Org; connection: OrgEhrConnection }): {
  ds: DataSource
  runs: Map<string, CdrIngestionRun>
  connectionRow: OrgEhrConnection
  auditLogs: unknown[]
} {
  const runs = new Map<string, CdrIngestionRun>()
  let connectionRow: OrgEhrConnection = Object.assign(
    Object.create(OrgEhrConnection.prototype),
    opts.connection,
  )
  const auditLogs: unknown[] = []
  let seq = 0

  const orgRepo = {
    findOneByOrFail: vi.fn(async () => opts.org),
    findOne: vi.fn(async () => opts.org),
    findOneBy: vi.fn(async () => opts.org),
  }

  const connRepo = {
    findOne: vi.fn(async () => ({ ...connectionRow })),
    findOneBy: vi.fn(async () => ({ ...connectionRow })),
    update: vi.fn(async (_id: number, patch: Partial<OrgEhrConnection>) => {
      connectionRow = Object.assign(Object.create(OrgEhrConnection.prototype), connectionRow, patch)
      return { affected: 1 }
    }),
    save: vi.fn(async (next: OrgEhrConnection) => {
      connectionRow = Object.assign(Object.create(OrgEhrConnection.prototype), connectionRow, next)
      return connectionRow
    }),
  }

  const runRepo = {
    create: vi.fn((data: Partial<CdrIngestionRun>) => {
      seq++
      return Object.assign(Object.create(CdrIngestionRun.prototype), {
        id: `run-id-${seq}`,
        slug: `run-slug-${seq}`,
        status: 'running',
        recordsSeen: 0,
        recordsWritten: 0,
        recordsSkipped: 0,
        errorsSummary: null,
        ...data,
      }) as CdrIngestionRun
    }),
    save: vi.fn(async (run: CdrIngestionRun) => {
      runs.set(run.id, Object.assign(Object.create(CdrIngestionRun.prototype), run))
      return run
    }),
    update: vi.fn(async (id: string, patch: Partial<CdrIngestionRun>) => {
      const existing = runs.get(id)
      if (existing != null) {
        runs.set(id, Object.assign(Object.create(CdrIngestionRun.prototype), existing, patch))
      }
      return { affected: existing != null ? 1 : 0 }
    }),
    findOne: vi.fn(
      async ({
        where,
      }: {
        where: { slug?: string; id?: string; orgId?: number; status?: string }
      }) => {
        for (const r of runs.values()) {
          if (where.slug != null && r.slug === where.slug) return { ...r }
          if (where.id != null && r.id === where.id) return { ...r }
          if (
            where.orgId != null &&
            where.status != null &&
            r.orgId === where.orgId &&
            r.status === where.status
          ) {
            return { ...r }
          }
        }
        return null
      },
    ),
  }

  const auditRepo = {
    insert: vi.fn(async (row: unknown) => {
      auditLogs.push(row)
      return { identifiers: [] }
    }),
  }

  const defaultRepo = {
    findOne: vi.fn(async () => null),
    find: vi.fn(async () => []),
    count: vi.fn(async () => 0),
    save: vi.fn(async (x: unknown) => x),
    create: vi.fn((x: unknown) => x),
    createQueryBuilder: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawMany: vi.fn(async () => []),
      getMany: vi.fn(async () => []),
      getCount: vi.fn(async () => 0),
    })),
  }

  const getRepository = (entity: unknown) => {
    if (entity === Org) return orgRepo
    if (entity === OrgEhrConnection) return connRepo
    if (entity === CdrIngestionRun) return runRepo
    if (entity === AuditLog) return auditRepo
    return defaultRepo
  }

  const ds = {
    getRepository,
    transaction: vi.fn(async (fn: (m: unknown) => Promise<unknown>) => fn({ getRepository })),
  } as unknown as DataSource

  return {
    ds,
    runs,
    get connectionRow() {
      return connectionRow
    },
    auditLogs,
  }
}

describe('harvestAbortAndAuth (QVR-247-AC13, AC14, AC16, AC18, AC28 b, AC29 c, Bob #3, BH247P-3)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('SunoClient abort-aware fetch, Retry-After sleep, and 503 non-retry (AC-13, AC-14, AC-16)', () => {
    it('aborts in-flight Retry-After backoff sleep immediately when signal aborts', async () => {
      const controller = new AbortController()
      const fetchImpl = vi.fn(async () =>
        jsonResponse({ detail: 'rate limited' }, 429, { 'retry-after': '120' }),
      )
      const client = new SunoClient({
        baseUrl: 'https://suno.test',
        token: 'tok',
        fetchImpl,
        maxRetries: 2,
        maxRateLimitRetries: 3,
        pageDelayMs: 0,
        signal: controller.signal,
      })

      const started = Date.now()
      const promise = client.getPatient('42')
      setTimeout(() => controller.abort(new HarvestBudgetAbortedError()), 20)
      await expect(promise).rejects.toThrow()
      expect(Date.now() - started).toBeLessThan(1_000)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('honors short Retry-After on 429 and does NOT retry HTTP 503', async () => {
      let calls = 0
      const fetch429 = vi.fn(async () => {
        calls++
        if (calls === 1) return jsonResponse({}, 429, { 'retry-after': '0' })
        return jsonResponse({ id: 42 }, 200)
      })
      const okClient = new SunoClient({
        baseUrl: 'https://suno.test',
        token: 'tok',
        fetchImpl: fetch429,
        maxRateLimitRetries: 3,
        pageDelayMs: 0,
      })
      await expect(okClient.getPatient('42')).resolves.toEqual({ id: 42 })
      expect(fetch429).toHaveBeenCalledTimes(2)

      const fetch503 = vi.fn(async () => jsonResponse({ detail: 'down' }, 503))
      const errClient = new SunoClient({
        baseUrl: 'https://suno.test',
        token: 'tok',
        fetchImpl: fetch503,
        maxRetries: 5,
        pageDelayMs: 0,
      })
      await expect(errClient.getPatient('42')).rejects.toBeInstanceOf(SunoServerError)
      expect(fetch503).toHaveBeenCalledTimes(1)

      // Exhausted 429 throws SunoRateLimitError
      const fetch429Always = vi.fn(async () => jsonResponse({}, 429, { 'retry-after': '0' }))
      const rlClient = new SunoClient({
        baseUrl: 'https://suno.test',
        token: 'tok',
        fetchImpl: fetch429Always,
        maxRateLimitRetries: 1,
        pageDelayMs: 0,
      })
      await expect(rlClient.getPatient('42')).rejects.toBeInstanceOf(SunoRateLimitError)
    })
  })

  describe('harvestAbortOutcome (Bob #3, AC-28 b)', () => {
    it('never misclassifies LostOrgIngestLeaseError as a budget abort', () => {
      const lost = new LostOrgIngestLeaseError(5, 'holder-1')
      const ac = new AbortController()
      ac.abort(lost)
      expect(isHarvestAbortError(lost, ac.signal)).toBe(false)
      expect(() => throwIfHarvestSignalAborted(ac.signal)).toThrow(LostOrgIngestLeaseError)

      const budgetAc = new AbortController()
      budgetAc.abort(new HarvestBudgetAbortedError())
      expect(isHarvestAbortError(new HarvestBudgetAbortedError(), budgetAc.signal)).toBe(true)
      expect(() => throwIfHarvestSignalAborted(budgetAc.signal)).toThrow(HarvestBudgetAbortedError)
    })

    it('persists completed-kind watermarks only, marks run interrupted(time_budget), and leaves lastSync* untouched', async () => {
      const runUpdates: Record<string, unknown>[] = []
      const connUpdates: Record<string, unknown>[] = []
      const ds = {
        transaction: vi.fn(async (fn: (m: unknown) => Promise<unknown>) =>
          fn({
            getRepository: (entity: unknown) => {
              if (entity === CdrIngestionRun) {
                return {
                  update: vi.fn(async (_id: string, patch: Record<string, unknown>) =>
                    runUpdates.push(patch),
                  ),
                }
              }
              if (entity === OrgEhrConnection) {
                return {
                  update: vi.fn(async (_id: number, patch: Record<string, unknown>) =>
                    connUpdates.push(patch),
                  ),
                }
              }
              throw new Error('unexpected')
            },
          }),
        ),
      } as unknown as DataSource

      const runStartedAt = '2026-09-15T15:00:00.000Z'
      await finalizeBudgetAbortedHarvest({
        dataSource: ds,
        runId: 'run-1',
        connectionId: 42,
        mode: 'incremental',
        profile: 'full',
        runStartedAt,
        harvestState: {
          incremental: {
            clinic: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            patient: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            visit: { updatedThrough: '2026-09-15T14:00:00.000Z' },
          },
        },
        kindsSucceeded: new Set(['clinic', 'patient']),
        policyListWasUnscoped: false,
        kindErrors: [],
        summaries: {
          seen: { clinic: 2, patient: 3, visit: 1 },
          written: { clinic: 2, patient: 3, visit: 0 },
          created: { clinic: 0, patient: 1, visit: 0 },
          updated: { clinic: 2, patient: 2, visit: 0 },
          unchanged: { clinic: 0, patient: 0, visit: 0 },
          skipped: { clinic: 0, patient: 0, visit: 0 },
        },
        now: new Date('2026-09-15T15:04:00.000Z'),
      })

      expect(runUpdates).toHaveLength(1)
      expect(runUpdates[0]).toMatchObject({
        status: 'interrupted',
        recordsSeen: 6,
        recordsWritten: 5,
        errorsSummary: expect.objectContaining({
          interrupted_reason: 'time_budget',
          kinds_succeeded: ['clinic', 'patient'],
        }),
      })

      expect(connUpdates).toHaveLength(1)
      // Completed kinds advanced; aborted 'visit' kind stayed at 14:00Z; lastSync* untouched
      const savedState = connUpdates[0]!.harvestState as {
        incremental: Record<string, { updatedThrough: string }>
      }
      expect(savedState.incremental.clinic!.updatedThrough).toBe(runStartedAt)
      expect(savedState.incremental.patient!.updatedThrough).toBe(runStartedAt)
      expect(savedState.incremental.visit!.updatedThrough).toBe('2026-09-15T14:00:00.000Z')
      expect(connUpdates[0]).not.toHaveProperty('lastSyncStatus')
      expect(connUpdates[0]).not.toHaveProperty('lastSyncAt')
      expect(connUpdates[0]).not.toHaveProperty('lastSyncRunId')
    })
  })

  describe('Full auth-failure & budget-abort chain through runVisitWindowPullForOrg -> CdrHarvestService -> SunoClient (AC-29 c, BH247P-3)', () => {
    function buildOrgAndConnection(): { org: Org; connection: OrgEhrConnection } {
      const org = {
        id: 5,
        slug: 'acme-clinic',
        name: 'Acme Clinic',
        type: 2,
        ehrSystem: 1,
        ehrPracticeId: '1333',
        deactivatedAt: null,
      } as Org
      const connection = {
        id: 55,
        orgId: 5,
        bearerTokenCiphertext: 'enc-token',
        autoSyncEnabled: true,
        autoSyncPausedAt: null,
        autoSyncPauseReason: null,
        scheduledFailureStreak: 0,
        lastScheduledSuccessAt: new Date('2026-09-15T10:00:00.000Z'),
        lastScheduledFinishedAt: new Date('2026-09-15T10:01:00.000Z'),
        lastSyncStatus: 'succeeded',
        lastSyncAt: new Date('2026-09-15T10:01:00.000Z'),
        patientCsvImportedAt: new Date('2026-09-01T00:00:00.000Z'),
        billingIdsRemappedAt: new Date('2026-09-01T00:00:00.000Z'),
        harvestState: {
          incremental: {
            clinic: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            ehr_user: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            appointment_type: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            tag: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            managed_care_plan: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            referral_source: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            patient: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            patient_policy: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            visit: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            device: { updatedThrough: '2026-09-15T14:00:00.000Z' },
            line_item: { updatedThrough: '2026-09-15T14:00:00.000Z' },
          },
        },
      } as unknown as OrgEhrConnection
      return { org, connection }
    }

    it('short-circuits on HTTP 401/403, strips body/token/PHI from kind_errors and logs, increments streak to 3-strike pause, leaves lastScheduledSuccessAt intact', async () => {
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      const secretBody = 'Bearer super-secret-tok-999 patient=Jane SecretDoe DOB=1960-01-01'
      const { org, connection } = buildOrgAndConnection()
      const harness = makeFakeHarvestDataSource({ org, connection })

      let callCount = 0
      const fetchForStatus = (status: 401 | 403) =>
        vi.fn(async (input: string | URL | Request) => {
          callCount++
          const url = String(input)
          // First kind (clinics) succeeds empty, second kind (users) returns auth failure with sensitive body
          if (url.includes('/v1/clinics/')) {
            return jsonResponse({ results: [], next: null }, 200)
          }
          return new Response(secretBody, { status })
        })

      const encryptedFields = {
        decrypt: vi.fn(async () => 'plain-suno-token'),
      } as never
      const platformSettings = {
        getSunoClientOptions: vi.fn(async () => ({
          baseUrl: 'https://suno.test',
          maxRetries: 1,
          maxRateLimitRetries: 1,
          pageDelayMs: 0,
        })),
      } as never

      const statuses: Array<401 | 403> = [401, 403, 401]
      for (let i = 0; i < statuses.length; i++) {
        callCount = 0
        const status = statuses[i]!
        const harvestService = new CdrHarvestService({
          dataSource: harness.ds,
          encryptedFields,
          platformSettings,
          createSunoClient: (token, signal) =>
            new SunoClient({
              baseUrl: 'https://suno.test',
              token,
              fetchImpl: fetchForStatus(status),
              maxRetries: 1,
              maxRateLimitRetries: 1,
              pageDelayMs: 0,
              signal,
            }),
        })

        const result = await runVisitWindowPullForOrg(
          { dataSource: harness.ds, harvestService },
          {
            org,
            connection: harness.connectionRow,
            sourceRef: 'suno-visit-window-tier2',
            trigger: 'tier2',
            heldLease: {
              holder: 'cdr-visit-window-test',
              onHeartbeat: vi.fn().mockResolvedValue(undefined),
            },
            nowFn: () => new Date('2026-09-15T15:00:00.000Z'),
            signal: new AbortController().signal,
          },
        )

        // 1 practice-guard probe (/v1/clinics/?limit=1) + 1 clinic list + 1 ehr_user (401/403), then short-circuited before all remaining 9 kinds
        expect(callCount).toBe(3)
        expect(result.status).toBe('failed')
        expect(harness.connectionRow.scheduledFailureStreak).toBe(i + 1)
        expect(harness.connectionRow.lastScheduledSuccessAt?.toISOString()).toBe(
          '2026-09-15T10:00:00.000Z',
        )

        const runRow = [...harness.runs.values()].find((r) => r.slug === result.runSlug)!
        expect(runRow.status).toBe('failed')
        const summary = runRow.errorsSummary as { kind_errors: Array<Record<string, unknown>> }
        expect(summary.kind_errors).toHaveLength(1)
        expect(summary.kind_errors[0]).toMatchObject({
          kind: 'ehr_user',
          error: `Suno auth error (HTTP ${status})`,
          httpStatus: status,
          isAuthError: true,
        })
        expect(JSON.stringify(runRow.errorsSummary)).not.toMatch(
          /super-secret-tok|SecretDoe|1960-01-01/,
        )
      }

      // 3rd auth failure auto-paused the practice
      expect(harness.connectionRow.autoSyncPausedAt).not.toBeNull()
      expect(harness.connectionRow.autoSyncPauseReason).toBe('consecutive_failures')

      // Zero sensitive body/token/PHI anywhere in stdout or stderr
      const allOutput = [...logSpy.mock.calls, ...errSpy.mock.calls].flat().map(String).join('\n')
      expect(allOutput).toContain('[cdr-visit-window] org=acme-clinic')
      expect(allOutput).toContain('status=failed')
      expect(allOutput).not.toMatch(/super-secret-tok|SecretDoe|1960-01-01/)
    })

    it('leaves scheduledFailureStreak unchanged on 5xx errors and on visit-window success (AC-29 c)', async () => {
      vi.spyOn(console, 'log').mockImplementation(() => undefined)
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      const { org, connection } = buildOrgAndConnection()
      connection.scheduledFailureStreak = 2
      const harness = makeFakeHarvestDataSource({ org, connection })
      const encryptedFields = { decrypt: vi.fn(async () => 'plain-tok') } as never
      const platformSettings = {
        getSunoClientOptions: vi.fn(async () => ({
          baseUrl: 'https://suno.test',
          maxRetries: 1,
          maxRateLimitRetries: 1,
          pageDelayMs: 0,
        })),
      } as never

      // 503 failure -> streak stays 2 (NOT incremented to 3 / NOT paused)
      const svc503 = new CdrHarvestService({
        dataSource: harness.ds,
        encryptedFields,
        platformSettings,
        createSunoClient: (token, signal) =>
          new SunoClient({
            baseUrl: 'https://suno.test',
            token,
            fetchImpl: vi.fn(async () => jsonResponse({ detail: 'bad gateway' }, 503)),
            maxRetries: 1,
            maxRateLimitRetries: 1,
            pageDelayMs: 0,
            signal,
          }),
      })
      const failRes = await runVisitWindowPullForOrg(
        { dataSource: harness.ds, harvestService: svc503 },
        {
          org,
          connection: harness.connectionRow,
          sourceRef: 'suno-visit-window-tier2',
          trigger: 'tier2',
          heldLease: {
            holder: 'cdr-visit-window-test',
            onHeartbeat: vi.fn().mockResolvedValue(undefined),
          },
          nowFn: () => new Date('2026-09-15T15:00:00.000Z'),
          signal: new AbortController().signal,
        },
      )
      expect(failRes.status).toBe('failed')
      expect(harness.connectionRow.scheduledFailureStreak).toBe(2)
      expect(harness.connectionRow.autoSyncPausedAt).toBeNull()

      // Clean visit-window success -> streak STILL stays 2 (only 30-min scheduled success resets it)
      const svcOk = new CdrHarvestService({
        dataSource: harness.ds,
        encryptedFields,
        platformSettings,
        createSunoClient: (token, signal) =>
          new SunoClient({
            baseUrl: 'https://suno.test',
            token,
            fetchImpl: vi.fn(async () => jsonResponse({ results: [], next: null }, 200)),
            maxRetries: 1,
            maxRateLimitRetries: 1,
            pageDelayMs: 0,
            signal,
          }),
      })
      const okRes = await runVisitWindowPullForOrg(
        { dataSource: harness.ds, harvestService: svcOk },
        {
          org,
          connection: harness.connectionRow,
          sourceRef: 'suno-visit-window-tier2',
          trigger: 'tier2',
          heldLease: {
            holder: 'cdr-visit-window-test',
            onHeartbeat: vi.fn().mockResolvedValue(undefined),
          },
          nowFn: () => new Date('2026-09-15T15:05:00.000Z'),
          signal: new AbortController().signal,
        },
      )
      expect(okRes.status).toBe('succeeded')
      expect(harness.connectionRow.scheduledFailureStreak).toBe(2)
      expect(harness.connectionRow.lastScheduledSuccessAt?.toISOString()).toBe(
        '2026-09-15T10:00:00.000Z',
      )
    })

    it('partial-work budget abort via real CdrHarvestService emits zero interrupted/failed tokens and preserves prior watermarks', async () => {
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      const { org, connection } = buildOrgAndConnection()
      const harness = makeFakeHarvestDataSource({ org, connection })
      const controller = new AbortController()

      const harvestService = new CdrHarvestService({
        dataSource: harness.ds,
        encryptedFields: { decrypt: vi.fn(async () => 'plain-tok') } as never,
        platformSettings: {
          getSunoClientOptions: vi.fn(async () => ({
            baseUrl: 'https://suno.test',
            maxRetries: 1,
            maxRateLimitRetries: 1,
            pageDelayMs: 0,
          })),
        } as never,
        createSunoClient: (token, signal) =>
          new SunoClient({
            baseUrl: 'https://suno.test',
            token,
            fetchImpl: vi.fn(async (input: string | URL | Request) => {
              const url = String(input)
              if (url.includes('/v1/clinics/')) {
                return jsonResponse({ results: [], next: null }, 200)
              }
              controller.abort(new HarvestBudgetAbortedError())
              throw new DOMException('Aborted', 'AbortError')
            }),
            maxRetries: 1,
            maxRateLimitRetries: 1,
            pageDelayMs: 0,
            signal,
          }),
      })

      const result = await runVisitWindowPullForOrg(
        { dataSource: harness.ds, harvestService },
        {
          org,
          connection: harness.connectionRow,
          sourceRef: 'suno-visit-window-tier2',
          trigger: 'tier2',
          heldLease: {
            holder: 'cdr-visit-window-test',
            onHeartbeat: vi.fn().mockResolvedValue(undefined),
          },
          nowFn: () => new Date('2026-09-15T15:00:00.000Z'),
          signal: controller.signal,
        },
      )

      expect(result.status).toBe('skipped')
      expect(result.skipReason).toBe('time-budget')
      expect(result.timeBudgetAborted).toBe(true)

      const runRow = [...harness.runs.values()].find((r) => r.slug === result.runSlug)!
      expect(runRow.status).toBe('interrupted')
      expect((runRow.errorsSummary as { interrupted_reason?: string }).interrupted_reason).toBe(
        'time_budget',
      )

      // Clinic advanced to 15:00Z, ehr_user stayed at 14:00Z, lastSync* stayed untouched
      const savedState = harness.connectionRow.harvestState as {
        incremental: Record<string, { updatedThrough: string }>
      }
      expect(savedState.incremental.clinic!.updatedThrough).toBe('2026-09-15T15:00:00.000Z')
      expect(savedState.incremental.ehr_user!.updatedThrough).toBe('2026-09-15T14:00:00.000Z')
      expect(harness.connectionRow.lastSyncStatus).toBe('succeeded')
      expect(harness.connectionRow.lastSyncAt?.toISOString()).toBe('2026-09-15T10:01:00.000Z')

      // ZERO interrupted or failed tokens on stdout/stderr (Flo Q3, BH247P-2)
      const allOutput = [...logSpy.mock.calls, ...errSpy.mock.calls].flat().map(String).join('\n')
      expect(allOutput).not.toMatch(/status=interrupted|status=failed/)
      expect(allOutput).toContain(
        '[cdr-visit-window] org=acme-clinic status=skipped skip=time-budget',
      )
    })

    it('harvestKindErrorFromException redacts auth messages and preserves non-auth diagnostics', () => {
      const generic = harvestKindErrorFromException('visit', new Error('network reset'))
      expect(generic).toEqual({ kind: 'visit', error: 'network reset' })
      expect(generic.isAuthError).toBeUndefined()

      const nonError = harvestKindErrorFromException('visit', 'raw string')
      expect(nonError).toEqual({ kind: 'visit', error: 'raw string' })

      const withReq = harvestKindErrorFromException(
        'visit',
        new SunoServerError('bad gateway', 502, {
          url: 'https://suno.test/v1/appointments/',
          params: { limit: '50' },
        }),
      )
      expect(withReq.requestUrl).toBe('https://suno.test/v1/appointments/')
      expect(withReq.requestParams).toEqual({ limit: '50' })
    })

    it('finalizeBudgetAbortedHarvest clears pending nested policies when patient_policy completed unscoped and supports metadata profile', async () => {
      const runUpdates: Record<string, unknown>[] = []
      const connUpdates: Record<string, unknown>[] = []
      const ds = {
        transaction: vi.fn(async (fn: (m: unknown) => Promise<unknown>) =>
          fn({
            getRepository: (entity: unknown) => {
              if (entity === CdrIngestionRun) {
                return {
                  update: vi.fn(async (_id: string, patch: Record<string, unknown>) =>
                    runUpdates.push(patch),
                  ),
                }
              }
              if (entity === OrgEhrConnection) {
                return {
                  update: vi.fn(async (_id: number, patch: Record<string, unknown>) =>
                    connUpdates.push(patch),
                  ),
                }
              }
              throw new Error('unexpected')
            },
          }),
        ),
      } as unknown as DataSource

      await finalizeBudgetAbortedHarvest({
        dataSource: ds,
        runId: 'run-meta',
        connectionId: 7,
        mode: 'incremental',
        profile: 'metadata',
        runStartedAt: '2026-09-15T15:00:00.000Z',
        harvestState: {
          pendingNestedPolicyPatientEhrIds: ['p1', 'p2'],
        },
        kindsSucceeded: new Set(['patient_policy']),
        policyListWasUnscoped: true,
        kindErrors: [],
        summaries: {
          seen: {},
          written: {},
          created: {},
          updated: {},
          unchanged: {},
          skipped: {},
        },
      })
      expect((runUpdates[0]!.errorsSummary as Record<string, unknown>).harvest_profile).toBe(
        'metadata',
      )
      expect(
        (connUpdates[0]!.harvestState as { pendingNestedPolicyPatientEhrIds?: string[] })
          .pendingNestedPolicyPatientEhrIds,
      ).toBeUndefined()
    })
  })
})
