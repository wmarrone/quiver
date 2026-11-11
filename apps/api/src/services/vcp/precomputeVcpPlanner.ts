import { type DataSource } from 'typeorm'
import { generateSlug, isPracticeOrgTypeCode } from '@quiver/types'
import { getCommitSha, getEnvName } from '../../config/env'
import { Org } from '../../entities/Org'
import { resolveKpiHistoryWindow } from '../kpiHistory/kpiHistoryWindow'
import { nightlyCohortSystemActor, systemAuditIdentity } from '../rpt/cohortRecomputeAudit'
import { resolveCohortDefinitionVersions } from '../rpt/resolveCohortDefinitionVersions'
import {
  isCohortRunFailure,
  runGuardedCohortRecompute,
  type GuardedCohortRunResult,
} from '../rpt/runGuardedCohortRecompute'
import {
  calendarMonthToIsoMonth,
  createRptProviderHoursService,
  enumerateCalendarMonths,
  type CalendarMonth,
  type RptProviderHoursService,
} from '../rpt/rptProviderHoursService'
import {
  acquireOrgIngestLease,
  LostOrgIngestLeaseError,
  releaseOrgIngestLease,
  renewOrgIngestLease,
} from '../cdr/orgIngestLease'
import { backfillVisitAnchorDates } from './backfillVisitAnchorDates'
import { referenceWallMonth } from './vcpTrailingWindow'

export type PrecomputeVcpPlannerOptions = {
  /** Inclusive trailing months ending at the current Chicago wall month. Default 13 (T12 + in-progress). */
  trailingMonths?: number
  /** Restrict to these org ids (after eligibility filter). */
  orgIds?: readonly number[]
  /** Restrict to a single org slug (resolved before eligibility filter). */
  orgSlug?: string
  /** Log planned work without writing. */
  dryRun?: boolean
  asOf?: Date
  /**
   * Re-derive visit_anchor_date from stamp provenance (same rule as ingest).
   */
  recomputeVisitDates?: boolean
  /**
   * When set, each org acquires a `background` lease before it writes and
   * skips the org when the lease is busy. The work queue holds the lease
   * itself and leaves this unset.
   */
  backgroundLease?: { holder: string; maxConcurrentHeavy: number }
  /** Queue runner: stop before the next write when this org's lease was lost. */
  throwIfLostLease?: () => void
  /**
   * Who asked for this cohort fill. Omitted on the CLI nightly job, which
   * records `vcp-nightly:<env>`. The work-queue handler always sets this.
   */
  cohortRequest?: {
    actorUserId: number | null
    actingAsUserId: number | null
    systemActor?: string
    receiptSlug?: string
    runSlug?: string
  }
  /** ECS task id for the audit. Null off ECS. */
  taskId?: string | null
}

export type PrecomputeOrgResult = {
  orgId: number
  slug: string
  /** Hours cells written (dry run: cells the job would consider). */
  hoursCells: number
  cohortMonths: number
  snapshotCells: number
  /** False when the org was skipped, the lease was lost, or this was a dry run. */
  completed: boolean
}

export type PrecomputeVcpPlannerResult = {
  from: CalendarMonth
  to: CalendarMonth
  orgIds: number[]
  dryRun: boolean
  /** Rows whose visit_anchor_date this run wrote. Zero on a dry run. */
  visitAnchorDatesUpdated: number
  results: PrecomputeOrgResult[]
}

export function trailingPrecomputeRange(
  trailingMonths: number,
  asOf = new Date(),
): { from: CalendarMonth; to: CalendarMonth } {
  const months = Math.max(1, Math.floor(trailingMonths))
  const wall = referenceWallMonth(asOf)
  const to: CalendarMonth = {
    year: wall.year,
    month: wall.month,
  }
  const startIndex = wall.month - 1 - (months - 1)
  const startDate = new Date(Date.UTC(wall.year, startIndex, 1))
  const from: CalendarMonth = {
    year: startDate.getUTCFullYear(),
    month: startDate.getUTCMonth() + 1,
  }
  return { from, to }
}

/**
 * Active practice orgs eligible for VCP precompute (aud/ENT, not deactivated).
 * Includes sample-data practices that have no OrgEhrConnection so local runs work.
 */
export async function listPrecomputeEligibleOrgs(
  dataSource: DataSource,
  opts: { orgIds?: readonly number[]; orgSlug?: string } = {},
): Promise<Array<{ id: number; slug: string }>> {
  const repo = dataSource.getRepository(Org)
  const qb = repo
    .createQueryBuilder('o')
    .select(['o.id', 'o.slug', 'o.type'])
    .where('o.deactivatedAt IS NULL')
    .orderBy('o.id', 'ASC')

  if (opts.orgSlug != null && opts.orgSlug.length > 0) {
    qb.andWhere('o.slug = :slug', { slug: opts.orgSlug })
  }
  if (opts.orgIds != null && opts.orgIds.length > 0) {
    qb.andWhere('o.id IN (:...ids)', { ids: [...opts.orgIds] })
  }

  const rows = await qb.getMany()
  return rows.filter((o) => isPracticeOrgTypeCode(o.type)).map((o) => ({ id: o.id, slug: o.slug }))
}

async function precomputeOrgHours(
  hours: RptProviderHoursService,
  orgId: number,
  months: readonly CalendarMonth[],
  dryRun: boolean,
  throwIfLostLease?: () => void,
): Promise<number> {
  if (dryRun) {
    const locationIds = await hours.listActiveLocationIds(orgId)
    return locationIds.length * months.length
  }
  // Deliberately not `sumRollupLocationHoursForMonths`: that one gates writes on
  // VCP_PLANNER_LAZY_MATERIALIZE, which is off in prod precisely because this
  // job is supposed to own the fills.
  return hours.materializeRollupLocationHoursForMonths([orgId], months, { throwIfLostLease })
}

async function precomputeOrgCohorts(
  dataSource: DataSource,
  orgId: number,
  from: CalendarMonth,
  to: CalendarMonth,
  dryRun: boolean,
  throwIfLostLease: (() => void) | undefined,
  cohortRequest: PrecomputeVcpPlannerOptions['cohortRequest'],
  taskId: string | null | undefined,
): Promise<{ months: number; skippedSnapshot: boolean; snapshotRows: number }> {
  const months = enumerateCalendarMonths(from, to)
  if (dryRun || months.length === 0) {
    return { months: months.length, skippedSnapshot: false, snapshotRows: 0 }
  }
  const versions = await resolveCohortDefinitionVersions(
    dataSource,
    orgId,
    calendarMonthToIsoMonth(from),
    calendarMonthToIsoMonth(to),
  )
  const actorUserId = cohortRequest?.actorUserId ?? null
  const systemActor =
    actorUserId == null
      ? (cohortRequest?.systemActor ?? nightlyCohortSystemActor())
      : cohortRequest?.systemActor
  const identity = systemAuditIdentity(
    orgId,
    systemActor,
    actorUserId,
    cohortRequest?.actingAsUserId ?? null,
  )
  const result = await runGuardedCohortRecompute({
    dataSource,
    orgId,
    from: calendarMonthToIsoMonth(from),
    to: calendarMonthToIsoMonth(to),
    runSlug: cohortRequest?.runSlug ?? generateSlug(),
    identity,
    oldVersion: versions.oldVersion,
    newVersion: versions.newVersion,
    environment: getEnvName(),
    commitSha: getCommitSha(),
    writeIntent: true,
    throwIfLostLease,
    receiptSlug: cohortRequest?.receiptSlug,
    taskId,
  })
  return cohortRunResult(result)
}

function cohortRunResult(result: GuardedCohortRunResult): {
  months: number
  skippedSnapshot: boolean
  snapshotRows: number
} {
  switch (result.outcome) {
    case 'completed':
      return {
        months: result.counts.monthsVisited,
        skippedSnapshot: false,
        snapshotRows: result.snapshotRows,
      }
    case 'skipped_lock_held':
      return { months: 0, skippedSnapshot: true, snapshotRows: 0 }
    case 'malformed_payload':
    case 'lock_expired_before_start':
    case 'version_changed':
    case 'cohort_lock_lost':
    case 'handler_failed':
    case 'completion_audit_failed':
      if (!isCohortRunFailure(result.outcome)) {
        const skipped: never = result.outcome
        throw new Error(`Cohort recompute did not complete: ${String(skipped)}`)
      }
      throw new Error(`Cohort recompute did not complete: ${result.outcome}`)
    default: {
      const unreachable: never = result.outcome
      throw new Error(`Cohort recompute did not complete: ${String(unreachable)}`)
    }
  }
}

/**
 * Fill hours + recompute cohort membership + write metric snapshot primitives
 * for eligible practice orgs over a trailing month window. Idempotent; safe to re-run.
 */
export async function precomputeAllOrgs(
  dataSource: DataSource,
  opts: PrecomputeVcpPlannerOptions = {},
): Promise<PrecomputeVcpPlannerResult> {
  const trailingMonths = opts.trailingMonths ?? 13
  const dryRun = opts.dryRun === true
  const asOf = opts.asOf ?? new Date()
  const { from, to } = trailingPrecomputeRange(trailingMonths, asOf)
  const months = enumerateCalendarMonths(from, to)

  const orgs = await listPrecomputeEligibleOrgs(dataSource, {
    orgIds: opts.orgIds,
    orgSlug: opts.orgSlug,
  })

  let visitAnchorDatesUpdated = 0

  const hours = createRptProviderHoursService(dataSource)
  const results: PrecomputeOrgResult[] = []

  for (const org of orgs) {
    const lease = opts.backgroundLease
    let held = false
    let lostLease: LostOrgIngestLeaseError | null = null
    let renewTimer: ReturnType<typeof setInterval> | undefined
    if (lease != null && !dryRun) {
      const acquired = await acquireOrgIngestLease(dataSource, {
        orgId: org.id,
        holder: lease.holder,
        class: 'background',
        countTowardCap: false,
        caps: { maxConcurrent: 1, maxConcurrentHeavy: 1 },
        backgroundCap: lease.maxConcurrentHeavy,
        now: asOf,
      })
      if (!acquired.ok) {
        console.log(`[precompute] org=${org.slug} status=skipped skip=${acquired.reason}`)
        results.push({
          orgId: org.id,
          slug: org.slug,
          hoursCells: 0,
          cohortMonths: 0,
          snapshotCells: 0,
          completed: false,
        })
        continue
      }
      held = true
      renewTimer = setInterval(() => {
        void renewOrgIngestLease(dataSource, org.id, lease.holder).catch((err: unknown) => {
          if (err instanceof LostOrgIngestLeaseError) {
            lostLease = err
            return
          }
          console.error(`[precompute] org=${org.slug} lease-renew-failed`)
        })
      }, 30_000)
      renewTimer.unref?.()
    }
    const throwIfLost = (): void => {
      opts.throwIfLostLease?.()
      if (lostLease != null) throw lostLease
    }
    try {
      throwIfLost()
      if (!dryRun) {
        visitAnchorDatesUpdated += await backfillVisitAnchorDates(dataSource, {
          orgIds: [org.id],
          force: opts.recomputeVisitDates === true,
          throwIfLostLease: throwIfLost,
        })
      }
      throwIfLost()
      const widened = dryRun
        ? { from, widened: false }
        : await resolveKpiHistoryWindow(dataSource, org.id, from, to)
      const orgFrom = widened.from
      const orgMonths = orgFrom === from ? months : enumerateCalendarMonths(orgFrom, to)
      const hoursCells = await precomputeOrgHours(hours, org.id, orgMonths, dryRun, throwIfLost)
      throwIfLost()
      const cohort = await precomputeOrgCohorts(
        dataSource,
        org.id,
        orgFrom,
        to,
        dryRun,
        throwIfLost,
        opts.cohortRequest,
        opts.taskId,
      )
      throwIfLost()
      results.push({
        orgId: org.id,
        slug: org.slug,
        hoursCells,
        cohortMonths: cohort.months,
        snapshotCells: dryRun ? 0 : cohort.snapshotRows,
        completed: !dryRun,
      })
    } catch (err) {
      if (lease != null && err instanceof LostOrgIngestLeaseError) {
        console.error(`[precompute] org=${org.slug} status=skipped outcome=lost_lease`)
        results.push({
          orgId: org.id,
          slug: org.slug,
          hoursCells: 0,
          cohortMonths: 0,
          snapshotCells: 0,
          completed: false,
        })
        continue
      }
      throw err
    } finally {
      if (renewTimer != null) clearInterval(renewTimer)
      if (held && lease != null) {
        await releaseOrgIngestLease(dataSource, org.id, lease.holder)
      }
    }
  }

  if (!dryRun) {
    console.log(
      `[precompute] visitAnchorDatesUpdated=${visitAnchorDatesUpdated}` +
        ` recomputeVisitDates=${opts.recomputeVisitDates === true}`,
    )
  }

  return {
    from,
    to,
    orgIds: orgs.map((o) => o.id),
    dryRun,
    visitAnchorDatesUpdated,
    results,
  }
}

/** Resolve `--org <slug|id>` into either a slug filter or an orgIds filter. */
export function parseOrgSelector(raw: string): { orgSlug?: string; orgIds?: number[] } {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return {}
  if (/^\d+$/.test(trimmed)) {
    return { orgIds: [Number.parseInt(trimmed, 10)] }
  }
  return { orgSlug: trimmed }
}
