import type { DataSource } from 'typeorm'
import {
  cohortRecomputeNow,
  COHORT_RECOMPUTE_PENDING_TTL_MS,
  COHORT_RECOMPUTE_RUNNING_TTL_MS,
} from './cohortRecomputeClock'

export class CohortFenceLostError extends Error {
  constructor() {
    super('Cohort recompute lock fence failed')
    this.name = 'CohortFenceLostError'
  }
}

type SqlFragment = { expr: string; params: unknown[] }

function affectedRows(result: unknown): number {
  const header =
    typeof result === 'object' && result != null && !Array.isArray(result)
      ? (result as { affectedRows?: number })
      : Array.isArray(result) && typeof result[0] === 'object' && result[0] != null
        ? (result[0] as { affectedRows?: number })
        : null
  return Number(header?.affectedRows ?? 0)
}

function nowFragment(now: Date | null): SqlFragment {
  if (now == null) return { expr: 'NOW(3)', params: [] }
  return { expr: '?', params: [now] }
}

function expiresFragment(now: Date | null, ttlMs: number): SqlFragment {
  if (now == null) {
    const minutes = ttlMs / 60_000
    if (!Number.isInteger(minutes) || minutes <= 0) {
      throw new Error('Cohort lock TTL must be a positive whole number of minutes')
    }
    return { expr: `DATE_ADD(NOW(3), INTERVAL ${minutes} MINUTE)`, params: [] }
  }
  return { expr: '?', params: [new Date(now.getTime() + ttlMs)] }
}

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value)
}

export async function acquireCohortRecomputeLock(
  dataSource: DataSource,
  orgId: number,
  holder: string,
  ttlMs: number = COHORT_RECOMPUTE_PENDING_TTL_MS,
): Promise<boolean> {
  const now = cohortRecomputeNow()
  const acquired = nowFragment(now)
  const expires = expiresFragment(now, ttlMs)
  try {
    await dataSource.query(
      `
      INSERT INTO rpt_org_cohort_recompute_lock (org_id, holder, acquired_at, expires_at)
      VALUES (?, ?, ${acquired.expr}, ${expires.expr})
      `,
      [orgId, holder, ...acquired.params, ...expires.params],
    )
    return true
  } catch (err) {
    if (!isDuplicateKey(err)) throw err
  }

  const predicate = nowFragment(cohortRecomputeNow())
  const nextExpires = expiresFragment(cohortRecomputeNow(), ttlMs)
  const nextAcquired = nowFragment(cohortRecomputeNow())
  const updated = await dataSource.query(
    `
    UPDATE rpt_org_cohort_recompute_lock
      SET holder = ?, acquired_at = ${nextAcquired.expr}, expires_at = ${nextExpires.expr}
      WHERE org_id = ? AND expires_at <= ${predicate.expr}
    `,
    [holder, ...nextAcquired.params, ...nextExpires.params, orgId, ...predicate.params],
  )
  return affectedRows(updated) === 1
}

/** Extends only an unexpired row owned by this holder. Zero rows means the handoff is lost. */
export async function renewCohortRecomputeLock(
  dataSource: DataSource,
  orgId: number,
  holder: string,
  ttlMs: number = COHORT_RECOMPUTE_RUNNING_TTL_MS,
): Promise<boolean> {
  const now = cohortRecomputeNow()
  const expires = expiresFragment(now, ttlMs)
  const predicate = nowFragment(now)
  const updated = await dataSource.query(
    `
    UPDATE rpt_org_cohort_recompute_lock
      SET expires_at = ${expires.expr}
      WHERE org_id = ? AND holder = ? AND expires_at > ${predicate.expr}
    `,
    [...expires.params, orgId, holder, ...predicate.params],
  )
  return affectedRows(updated) === 1
}

/** Deletes only this holder's row. A takeover is left in place. */
export async function releaseCohortRecomputeLock(
  dataSource: DataSource,
  orgId: number,
  holder: string,
): Promise<void> {
  await dataSource.query(
    `DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id = ? AND holder = ?`,
    [orgId, holder],
  )
}

export type CohortLockRow = {
  holder: string
  expiresAt: Date
}

export async function readCohortRecomputeLock(
  dataSource: DataSource,
  orgId: number,
): Promise<CohortLockRow | null> {
  const rows = (await dataSource.query(
    `
    SELECT holder, expires_at AS expiresAt
    FROM rpt_org_cohort_recompute_lock
    WHERE org_id = ?
    `,
    [orgId],
  )) as Array<{ holder: string; expiresAt: Date | string }>
  const row = rows[0]
  if (row == null) return null
  return { holder: row.holder, expiresAt: asDate(row.expiresAt) }
}

export function lockHeldBy(row: CohortLockRow | null, holder: string, now: Date): boolean {
  if (row == null) return false
  return row.holder === holder && row.expiresAt.getTime() > now.getTime()
}

/**
 * Production compares `expires_at` to the database clock. Tests bind the
 * injected clock in place of `NOW(3)`, the same way acquire and renew do.
 */
export async function isCohortLockHeldBy(
  dataSource: DataSource,
  orgId: number,
  holder: string,
): Promise<boolean> {
  const predicate = nowFragment(cohortRecomputeNow())
  const rows = (await dataSource.query(
    `
    SELECT 1 AS held
    FROM rpt_org_cohort_recompute_lock
    WHERE org_id = ? AND holder = ? AND expires_at > ${predicate.expr}
    LIMIT 1
    `,
    [orgId, holder, ...predicate.params],
  )) as unknown
  return Array.isArray(rows) && rows.length > 0
}

/**
 * Row lock inside the month transaction. Abort unless this holder is still unexpired.
 * Callers that omit the fence do not run this statement.
 */
export async function assertCohortFence(
  query: (sql: string, params?: unknown[]) => Promise<unknown>,
  orgId: number,
  holder: string,
): Promise<void> {
  const now = cohortRecomputeNow()
  const rows = (await query(
    now == null
      ? `
        SELECT holder, expires_at AS expiresAt, NOW(3) AS dbNow
        FROM rpt_org_cohort_recompute_lock
        WHERE org_id = ?
        FOR UPDATE
        `
      : `
        SELECT holder, expires_at AS expiresAt
        FROM rpt_org_cohort_recompute_lock
        WHERE org_id = ?
        FOR UPDATE
        `,
    [orgId],
  )) as Array<{ holder: string; expiresAt: Date | string; dbNow?: Date | string }>
  const row = rows[0]
  if (row == null || row.holder !== holder) {
    throw new CohortFenceLostError()
  }
  const expiresAt = asDate(row.expiresAt)
  const comparedTo = now ?? (row.dbNow != null ? asDate(row.dbNow) : null)
  if (comparedTo == null || expiresAt.getTime() <= comparedTo.getTime()) {
    throw new CohortFenceLostError()
  }
}

function isDuplicateKey(err: unknown): boolean {
  const driver = err as {
    errno?: number
    code?: string
    driverError?: { errno?: number; code?: string }
  }
  const errno = driver.driverError?.errno ?? driver.errno
  const code = driver.driverError?.code ?? driver.code
  return errno === 1062 || code === 'ER_DUP_ENTRY'
}
