import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { appendAuditEvent } from '../../audit/AuditLogWriter'
import type { DataSource } from 'typeorm'
import {
  enqueueLocationTimeZoneChange,
  enqueueScheduledWork,
  enqueueVcpPrecompute,
  interruptRunningForHolder,
  listScheduledWorkForOrg,
  markWorkRunning,
  reclaimStaleRunningWork,
  releaseOrphanWorkQueueLeases,
} from '../scheduledWorkQueue'

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../config/env', () => ({
  getAuthSystemAuditOrgId: () => 1,
  getEnvName: () => 'test',
  getCommitSha: () => null,
}))

type MemRow = {
  id: number
  slug: string
  orgId: number
  kind: string
  payloadJson: unknown
  status: string
  attempt: number
  outcome: string | null
  availableAt: Date
  claimedAt: Date | null
  finishedAt: Date | null
  requestedByUserId: number | null
  holder: string | null
  lastError: string | null
  origin?: string | null
  actingAsUserId?: number | null
}

function mergeVisitPayload(current: unknown, incoming: unknown): unknown {
  const left = current as { scope?: string; locationSlugs?: unknown }
  const right = incoming as { scope?: string; locationSlugs?: unknown }
  if (left.scope === 'org' || right.scope === 'org') return { scope: 'org' }
  const existing = Array.isArray(left.locationSlugs) ? left.locationSlugs : []
  const next = Array.isArray(right.locationSlugs) ? right.locationSlugs : []
  return { scope: 'locations', locationSlugs: [...existing, ...next] }
}

function createWorkDb() {
  const rows: MemRow[] = []
  const sql: string[] = []
  let nextId = 1

  const query = vi.fn(async (statement: string, params: unknown[] = []) => {
    const compact = statement.replace(/\s+/g, ' ').trim()
    sql.push(compact)

    if (
      compact.startsWith('INSERT INTO scheduled_work_item') &&
      compact.includes('ON DUPLICATE KEY UPDATE')
    ) {
      const [
        slug,
        orgId,
        kind,
        payloadText,
        availableAt,
        attempt,
        requestedByUserId,
        origin,
        actingAsUserId,
      ] = params as [
        string,
        number,
        string,
        string,
        Date,
        number,
        number | null,
        string | null,
        number | null,
      ]
      const incoming = JSON.parse(payloadText) as unknown
      const pending = rows.find(
        (row) => row.orgId === orgId && row.kind === kind && row.status === 'pending',
      )
      if (pending != null) {
        pending.payloadJson =
          kind === 'vcp.recompute_visit_dates'
            ? mergeVisitPayload(pending.payloadJson, incoming)
            : pending.payloadJson
        pending.attempt = Math.max(pending.attempt, attempt)
        pending.availableAt = availableAt
        if (pending.requestedByUserId == null) {
          pending.origin = origin
          pending.actingAsUserId = actingAsUserId
          pending.requestedByUserId = requestedByUserId
        }
        return { affectedRows: 2 }
      }
      rows.push({
        id: nextId++,
        slug,
        orgId,
        kind,
        payloadJson: incoming,
        status: 'pending',
        attempt,
        outcome: null,
        availableAt,
        claimedAt: null,
        finishedAt: null,
        requestedByUserId,
        holder: null,
        lastError: null,
        origin,
        actingAsUserId,
      })
      return { affectedRows: 1 }
    }

    if (compact.includes('FROM audit_log')) return []

    if (compact.startsWith('UPDATE scheduled_work_item') && compact.includes("'attempt_limit'")) {
      const [payloadText, , finishedAt, attempt, orgId, kind] = params as [
        string,
        string,
        Date,
        number,
        number,
        string,
      ]
      const pending = rows.find(
        (row) => row.orgId === orgId && row.kind === kind && row.status === 'pending',
      )
      if (pending == null) return { affectedRows: 0 }
      pending.payloadJson = JSON.parse(payloadText) as unknown
      pending.status = 'failed'
      pending.outcome = 'attempt_limit'
      pending.attempt = attempt
      pending.finishedAt = finishedAt
      pending.lastError = 'attempt_limit'
      return { affectedRows: 1 }
    }

    if (
      compact.startsWith('INSERT INTO scheduled_work_item') &&
      compact.includes("'attempt_limit'")
    ) {
      const [
        slug,
        orgId,
        kind,
        payloadText,
        availableAt,
        finishedAt,
        attempt,
        ,
        requestedByUserId,
      ] = params as [string, number, string, string, Date, Date, number, string, number | null]
      rows.push({
        id: nextId++,
        slug,
        orgId,
        kind,
        payloadJson: JSON.parse(payloadText) as unknown,
        status: 'failed',
        attempt,
        outcome: 'attempt_limit',
        availableAt,
        claimedAt: null,
        finishedAt,
        requestedByUserId,
        holder: null,
        lastError: 'attempt_limit',
      })
      return { affectedRows: 1 }
    }

    if (compact.startsWith('SELECT') && compact.includes("outcome = 'attempt_limit'")) {
      const [orgId, kind] = params as [number, string]
      return rows
        .filter(
          (row) => row.orgId === orgId && row.kind === kind && row.outcome === 'attempt_limit',
        )
        .sort((a, b) => b.id - a.id)
        .slice(0, 1)
    }

    if (compact.startsWith('SELECT') && compact.includes("status = 'pending'")) {
      const [orgId, kind] = params as [number, string]
      return rows.filter(
        (row) => row.orgId === orgId && row.kind === kind && row.status === 'pending',
      )
    }

    if (compact.startsWith('SELECT') && compact.includes("status = 'running' AND holder = ?")) {
      const [holder] = params as [string]
      return rows.filter((row) => row.status === 'running' && row.holder === holder)
    }

    if (compact.startsWith('UPDATE scheduled_work_item') && compact.includes("'interrupted'")) {
      const [outcome, code, finishedAt, attempt, id] = params as [
        string,
        string,
        Date,
        number,
        number,
      ]
      const row = rows.find((item) => item.id === id && item.status === 'running')
      if (row == null) return { affectedRows: 0 }
      row.status = 'interrupted'
      row.outcome = outcome
      row.lastError = code
      row.finishedAt = finishedAt
      row.attempt = attempt
      row.holder = null
      return { affectedRows: 1 }
    }

    throw new Error(`unhandled sql: ${compact}`)
  })

  return {
    ds: {
      query,
      getRepository: () => ({ delete: async () => ({ affected: 0 }) }),
    } as unknown as DataSource,
    rows,
    sql,
    seed(row: Omit<MemRow, 'id'> & { id?: number }) {
      rows.push({ ...row, id: row.id ?? nextId++ })
    },
  }
}

const now = new Date('2026-09-22T15:00:00.000Z')

describe('enqueueScheduledWork', () => {
  beforeEach(() => {
    vi.mocked(appendAuditEvent).mockClear()
  })

  it('refuses to insert vcp.precompute', async () => {
    const db = createWorkDb()
    await expect(
      enqueueScheduledWork(db.ds, {
        orgId: 4,
        kind: 'vcp.precompute',
        payload: {},
        now,
      }),
    ).rejects.toThrow('enqueueVcpPrecompute')
    expect(db.sql).toHaveLength(0)
  })

  it('leaves HTTP enqueues for the request audit writer', async () => {
    const db = createWorkDb()
    await enqueueVcpPrecompute(db.ds, {
      orgId: 4,
      origin: 'operator',
      requestedByUserId: 3,
      recordJobAudit: false,
      now,
    })
    expect(appendAuditEvent).not.toHaveBeenCalled()
  })

  it('logs and still returns the slug when the enqueue audit insert throws', async () => {
    const db = createWorkDb()
    vi.mocked(appendAuditEvent).mockRejectedValueOnce(new Error('audit down'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const queued = await enqueueVcpPrecompute(db.ds, {
      orgId: 4,
      origin: 'timezone-save',
      requestedByUserId: null,
      now,
    })
    expect(queued.slug).toHaveLength(24)
    expect(error).toHaveBeenCalledWith(expect.stringContaining('enqueue-audit-failed'))
    error.mockRestore()
  })

  it('keeps the first writer when a later time-zone save is impersonated', async () => {
    const db = createWorkDb()
    await enqueueScheduledWork(db.ds, {
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payload: { scope: 'org' },
      requestedByUserId: 8,
      precomputeOrigin: 'operator-follow-on',
      recordJobAudit: false,
      now,
    })
    await enqueueLocationTimeZoneChange(db.ds, {
      orgId: 4,
      locationSlug: 'north',
      previousTimeZone: 'America/Chicago',
      nextTimeZone: 'America/Denver',
      requestedByUserId: 9,
      actingAsUserId: 3,
      recordJobAudit: false,
    })
    const pending = db.rows.find((row) => row.status === 'pending')
    expect(pending?.origin).toBe('operator-follow-on')
    expect(pending?.actingAsUserId).toBeNull()
    expect(pending?.requestedByUserId).toBe(8)
  })

  it('coalesces a second pending upsert and still allows a pending row while one is running', async () => {
    const db = createWorkDb()
    db.seed({
      slug: 'running-row',
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payloadJson: { scope: 'locations', locationSlugs: ['old'] },
      status: 'running',
      attempt: 1,
      outcome: null,
      availableAt: now,
      claimedAt: now,
      finishedAt: null,
      requestedByUserId: 1,
      holder: 'worker',
      lastError: null,
    })

    const first = await enqueueScheduledWork(db.ds, {
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payload: { scope: 'locations', locationSlugs: ['north'] },
      now,
    })
    const second = await enqueueScheduledWork(db.ds, {
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payload: { scope: 'locations', locationSlugs: ['south'] },
      now,
    })

    expect(db.sql[0]).toContain('ON DUPLICATE KEY UPDATE')
    expect(db.sql[0]).toContain('JSON_MERGE_PRESERVE')
    expect(db.sql[0]).toContain('{"scope":"org"}')
    expect(second.slug).toBe(first.slug)
    expect(second.status).toBe('pending')
    const pending = db.rows.filter((row) => row.status === 'pending')
    expect(pending).toHaveLength(1)
    expect(pending[0]?.payloadJson).toEqual({
      scope: 'locations',
      locationSlugs: ['north', 'south'],
    })
    expect(db.rows.some((row) => row.status === 'running')).toBe(true)
  })

  it('lets an org-scoped payload replace a location list', async () => {
    const db = createWorkDb()
    await enqueueScheduledWork(db.ds, {
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payload: { scope: 'locations', locationSlugs: ['north'] },
      now,
    })
    await enqueueScheduledWork(db.ds, {
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payload: { scope: 'org' },
      now,
    })
    const pending = db.rows.find((row) => row.status === 'pending')
    expect(pending?.payloadJson).toEqual({ scope: 'org' })
  })

  it('keeps slugs already pending when an interrupt writes the successor', async () => {
    const db = createWorkDb()
    db.seed({
      slug: 'run',
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payloadJson: { scope: 'locations', locationSlugs: ['north'] },
      status: 'running',
      attempt: 0,
      outcome: null,
      availableAt: now,
      claimedAt: now,
      finishedAt: null,
      requestedByUserId: 9,
      holder: 'worker-1',
      lastError: null,
    })
    db.seed({
      slug: 'queued',
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payloadJson: { scope: 'locations', locationSlugs: ['south'] },
      status: 'pending',
      attempt: 0,
      outcome: null,
      availableAt: now,
      claimedAt: null,
      finishedAt: null,
      requestedByUserId: 9,
      holder: null,
      lastError: null,
    })

    await interruptRunningForHolder(db.ds, 'worker-1', 'shutdown', now)

    const interrupted = db.rows.find((row) => row.status === 'interrupted')
    const pending = db.rows.find((row) => row.status === 'pending')
    expect(interrupted?.outcome).toBe('shutdown')
    expect(interrupted?.attempt).toBe(1)
    expect(pending?.payloadJson).toEqual({
      scope: 'locations',
      locationSlugs: ['south', 'north'],
    })
    expect(pending?.attempt).toBe(1)
  })

  it('does not re-queue an interrupted vcp.precompute row', async () => {
    const db = createWorkDb()
    db.seed({
      slug: 'run',
      orgId: 4,
      kind: 'vcp.precompute',
      payloadJson: {},
      status: 'running',
      attempt: 0,
      outcome: null,
      availableAt: now,
      claimedAt: now,
      finishedAt: null,
      requestedByUserId: null,
      holder: 'worker-1',
      lastError: null,
    })

    await interruptRunningForHolder(db.ds, 'worker-1', 'shutdown', now)

    expect(db.rows.find((row) => row.status === 'pending')).toBeUndefined()
    expect(db.rows.find((row) => row.status === 'interrupted')?.outcome).toBe('shutdown')
    expect(db.sql.some((statement) => statement.startsWith('INSERT'))).toBe(false)
    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        details: expect.objectContaining({ outcome: 'failed', reason: 'interrupted' }),
      }),
    )
  })

  it('keeps the time-zone origin on the visit-date row queued after an interrupt', async () => {
    const db = createWorkDb()
    db.seed({
      slug: 'run',
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payloadJson: { scope: 'locations', locationSlugs: ['north'] },
      status: 'running',
      attempt: 0,
      outcome: null,
      availableAt: now,
      claimedAt: now,
      finishedAt: null,
      requestedByUserId: 9,
      holder: 'worker-1',
      lastError: null,
      origin: 'timezone-save',
      actingAsUserId: 3,
    })

    await interruptRunningForHolder(db.ds, 'worker-1', 'shutdown', now)

    const pending = db.rows.find((row) => row.status === 'pending')
    expect(pending?.origin).toBe('timezone-save')
    expect(pending?.actingAsUserId).toBe(3)
  })

  it('keeps queued locations on the failed row after the third interruption', async () => {
    const db = createWorkDb()
    db.seed({
      slug: 'run',
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payloadJson: { scope: 'locations', locationSlugs: ['north'] },
      status: 'running',
      attempt: 2,
      outcome: null,
      availableAt: now,
      claimedAt: now,
      finishedAt: null,
      requestedByUserId: 9,
      holder: 'worker-1',
      lastError: null,
    })
    db.seed({
      slug: 'queued',
      orgId: 4,
      kind: 'vcp.recompute_visit_dates',
      payloadJson: { scope: 'locations', locationSlugs: ['south'] },
      status: 'pending',
      attempt: 0,
      outcome: null,
      availableAt: now,
      claimedAt: null,
      finishedAt: null,
      requestedByUserId: 9,
      holder: null,
      lastError: null,
    })

    await interruptRunningForHolder(db.ds, 'worker-1', 'shutdown', now)

    expect(db.rows.find((row) => row.status === 'pending')).toBeUndefined()
    const failed = db.rows.find((row) => row.outcome === 'attempt_limit')
    expect(failed?.status).toBe('failed')
    expect(failed?.payloadJson).toEqual({
      scope: 'locations',
      locationSlugs: ['south', 'north'],
    })
  })
})

describe('markWorkRunning', () => {
  it('accepts an OkPacket wrapped in an array', async () => {
    const query = vi.fn().mockResolvedValue([{ affectedRows: 1 }])
    const marked = await markWorkRunning(
      { query } as unknown as DataSource,
      {
        id: 1,
        slug: 'work',
        orgId: 4,
        kind: 'vcp.precompute',
        payload: {},
        attempt: 0,
        requestedByUserId: null,
        origin: 'operator',
        actingAsUserId: null,
      },
      'worker',
      now,
    )
    expect(marked).toBe(true)
  })
})

describe('enqueueLocationTimeZoneChange', () => {
  it('enqueues only the changed location and skips an unchanged zone', async () => {
    const db = createWorkDb()
    const unchanged = await enqueueLocationTimeZoneChange(db.ds, {
      orgId: 4,
      locationSlug: 'north',
      previousTimeZone: 'America/Chicago',
      nextTimeZone: 'America/Chicago',
      requestedByUserId: 3,
    })
    expect(unchanged).toBeNull()
    expect(db.sql).toHaveLength(0)

    const queued = await enqueueLocationTimeZoneChange(db.ds, {
      orgId: 4,
      locationSlug: 'north',
      previousTimeZone: 'America/Chicago',
      nextTimeZone: 'America/Denver',
      requestedByUserId: 3,
    })
    expect(queued?.kind).toBe('vcp.recompute_visit_dates')
    expect(queued?.status).toBe('pending')
    expect(db.rows[0]?.payloadJson).toEqual({
      scope: 'locations',
      locationSlugs: ['north'],
    })
    expect(db.sql.join('\n')).not.toContain('cdr_visit')
  })

  it('is the location update path and does not call the backfill', () => {
    const src = readFileSync(join(__dirname, '../../../controllers/locationController.ts'), 'utf8')
    expect(src).toContain('enqueueLocationTimeZoneChange(em,')
    expect(src).not.toContain('backfillVisitAnchorDates')
  })
})

describe('listScheduledWorkForOrg', () => {
  it('keeps an older pending row and prefers a running row over a newer pending row', async () => {
    const open = [
      workEntity(3, 'vcp.precompute', 'pending'),
      workEntity(2, 'vcp.precompute', 'running'),
      workEntity(1, 'vcp.recompute_visit_dates', 'pending'),
    ]
    const find = vi.fn().mockResolvedValue(open)
    const findOne = vi.fn()
    const ds = {
      getRepository: () => ({ find, findOne }),
    } as unknown as DataSource

    const items = await listScheduledWorkForOrg(ds, 4)

    expect(find.mock.calls[0]?.[0]).not.toHaveProperty('take')
    expect(items.find((item) => item.kind === 'vcp.precompute')?.status).toBe('running')
    expect(items.find((item) => item.kind === 'vcp.recompute_visit_dates')?.status).toBe('pending')
    expect(findOne).toHaveBeenCalledTimes(2)
    expect(items.find((item) => item.kind === 'noah_es.drain_events')).toBeUndefined()
  })
})

describe('reclaimStaleRunningWork', () => {
  it('selects stale rows by heartbeat_at', async () => {
    const query = vi.fn().mockResolvedValue([])
    await reclaimStaleRunningWork({ query } as unknown as DataSource, now)
    const sql = String(query.mock.calls[0]?.[0])
    expect(sql).toContain('heartbeat_at <')
    expect(sql).not.toContain('claimed_at <')
  })
})

describe('releaseOrphanWorkQueueLeases', () => {
  it('drops old work-queue leases that have no running row', async () => {
    const query = vi.fn().mockResolvedValue({ affectedRows: 0 })
    await releaseOrphanWorkQueueLeases({ query } as unknown as DataSource, now)
    const sql = String(query.mock.calls[0]?.[0])
    expect(sql).toContain("l.holder LIKE 'work-queue-%'")
    expect(sql).toContain("w.status = 'running'")
    expect(sql).toContain('l.acquired_at <')
    const cutoff = query.mock.calls[0]?.[1] as Date[]
    expect(now.getTime() - cutoff[0]!.getTime()).toBe(60_000)
  })
})

function workEntity(id: number, kind: string, status: string) {
  return {
    id,
    slug: `work-${id}`,
    orgId: 4,
    kind,
    payloadJson: {},
    status,
    attempt: 0,
    outcome: null,
    availableAt: now,
    claimedAt: status === 'running' ? now : null,
    finishedAt: null,
    requestedByUserId: null,
    holder: status === 'running' ? 'worker-1' : null,
  }
}
