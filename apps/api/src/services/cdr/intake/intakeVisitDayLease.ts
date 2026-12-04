import type { DataSource } from 'typeorm'
import { CdrIntakeVisitDayLease } from '../../../entities/CdrIntakeVisitDayLease'
import { interruptRunningVisitDayIntakeForOrg } from '../staleIngestRuns'

export const INTAKE_VISIT_DAY_LEASE_MS = 90_000
export const INTAKE_VISIT_DAY_RENEW_MS = 30_000

export class LostIntakeVisitDayLeaseError extends Error {
  constructor(orgId: number) {
    super(`Lost cdr_intake_visit_day_lease for org ${orgId}`)
    this.name = 'LostIntakeVisitDayLeaseError'
  }
}

/**
 * Acquire the dedicated per-org visit-day intake lease (`cdr_intake_visit_day_lease`).
 * Independent of `cdr_org_ingest_lease` so Lane B never blocks or gets blocked by Lane A.
 * On expired lease takeover, interrupts ONLY `suno-visit-day-intake` running rows for that org.
 */
export async function acquireIntakeVisitDayLease(
  dataSource: DataSource,
  opts: {
    readonly orgId: number
    readonly holder: string
    readonly now?: Date
    readonly leaseMs?: number
  },
): Promise<boolean> {
  const now = opts.now ?? new Date()
  const leaseMs = opts.leaseMs ?? INTAKE_VISIT_DAY_LEASE_MS
  const expiresAt = new Date(now.getTime() + leaseMs)

  return dataSource.transaction(async (manager) => {
    const existing = await manager
      .createQueryBuilder(CdrIntakeVisitDayLease, 'lease')
      .setLock('pessimistic_write')
      .where('lease.org_id = :orgId', { orgId: opts.orgId })
      .getOne()

    if (existing != null && existing.expiresAt.getTime() > now.getTime()) {
      return false
    }

    const repo = manager.getRepository(CdrIntakeVisitDayLease)
    if (existing != null) {
      await repo.update({ orgId: opts.orgId }, { holder: opts.holder, acquiredAt: now, expiresAt })
      await interruptRunningVisitDayIntakeForOrg(manager, opts.orgId, {
        now,
        reason: 'stale_intake_visit_day_lease_takeover',
      })
      return true
    }

    try {
      await repo.insert({
        orgId: opts.orgId,
        holder: opts.holder,
        acquiredAt: now,
        expiresAt,
      })
      return true
    } catch {
      return false
    }
  })
}

export async function renewIntakeVisitDayLease(
  dataSource: DataSource,
  opts: {
    readonly orgId: number
    readonly holder: string
    readonly now?: Date
    readonly leaseMs?: number
  },
): Promise<boolean> {
  const now = opts.now ?? new Date()
  const leaseMs = opts.leaseMs ?? INTAKE_VISIT_DAY_LEASE_MS
  const expiresAt = new Date(now.getTime() + leaseMs)
  const result = await dataSource
    .getRepository(CdrIntakeVisitDayLease)
    .update({ orgId: opts.orgId, holder: opts.holder }, { expiresAt })
  return (result.affected ?? 0) > 0
}

export async function releaseIntakeVisitDayLease(
  dataSource: DataSource,
  opts: { readonly orgId: number; readonly holder: string },
): Promise<void> {
  await dataSource
    .getRepository(CdrIntakeVisitDayLease)
    .delete({ orgId: opts.orgId, holder: opts.holder })
}

export async function releaseAllIntakeVisitDayLeasesForHolder(
  dataSource: DataSource,
  holder: string,
): Promise<number> {
  const result = await dataSource.getRepository(CdrIntakeVisitDayLease).delete({ holder })
  return result.affected ?? 0
}
