import { generateSlug } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { getCommitSha, getEnvName } from '../../config/env'
import type { Principal } from '../../types/principal'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'
import { cohortRecomputeInstant } from './cohortRecomputeClock'
import { acquireCohortRecomputeLock, releaseCohortRecomputeLock } from './cohortRecomputeLock'
import {
  writeCohortCompletionIfAbsent,
  type CohortAuditIdentity,
  type CohortRunDetails,
} from './cohortRecomputeAudit'
import { resolveCohortDefinitionVersions } from './resolveCohortDefinitionVersions'
import { compareCalendarMonths, createRptPatientCohortsService } from './rptPatientCohortsService'
import {
  calendarMonthToIsoMonth,
  parseCalendarMonth,
  type CalendarMonth,
} from './rptProviderHoursService'
import {
  failedCompletionFromPayload,
  parseCohortPayload,
  payloadFromRun,
} from './cohortRecomputeRun'
import {
  failPendingCohortRecompute,
  insertCohortRecomputeWork,
} from '../workQueue/scheduledWorkQueue'

export class CohortRecomputeConflictError extends Error {
  constructor() {
    super('A recompute is already running for this org.')
    this.name = 'CohortRecomputeConflictError'
  }
}

export class CohortRecomputeRangeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CohortRecomputeRangeError'
  }
}

export type CohortIntentWriter = (orgId: number, details: CohortRunDetails) => Promise<void>

export type CohortRecomputeRequest = {
  from?: string
  to?: string
}

function identityFromPrincipal(principal: Principal): CohortAuditIdentity {
  return {
    actorUserId: principal.homeUserId,
    actorOrgId: principal.homeOrgId,
    effectiveOrgId: principal.effectiveOrgId,
    actingAsUserId: principal.actingAsUserId,
  }
}

async function runDetails(
  dataSource: DataSource,
  runSlug: string,
  orgId: number,
  from: string,
  to: string,
): Promise<CohortRunDetails> {
  const versions = await resolveCohortDefinitionVersions(dataSource, orgId, from, to)
  return {
    runSlug,
    from,
    to,
    orgId,
    oldVersion: versions.oldVersion,
    newVersion: versions.newVersion,
    environment: getEnvName(),
    commitSha: getCommitSha(),
  }
}

async function resolveWindow(
  dataSource: DataSource,
  orgId: number,
  request: CohortRecomputeRequest,
): Promise<{ from: CalendarMonth; to: CalendarMonth }> {
  const fromOverride = request.from != null ? parseCalendarMonth(request.from) : undefined
  const toOverride = request.to != null ? parseCalendarMonth(request.to) : undefined
  if (
    (request.from != null && fromOverride == null) ||
    (request.to != null && toOverride == null)
  ) {
    throw new CohortRecomputeRangeError('from/to must be YYYY-MM')
  }
  const cohorts = createRptPatientCohortsService(dataSource)
  const window = await cohorts.resolveRecomputeMonths(orgId, {
    from: fromOverride ?? undefined,
    to: toOverride ?? undefined,
  })
  if (compareCalendarMonths(window.from, window.to) > 0) {
    throw new CohortRecomputeRangeError('from must be on or before to')
  }
  return window
}

/**
 * The controller checks the audit hook, then calls this with an intent writer.
 * Lock, intent, and a plain insert. The lock is released when a later step fails.
 */
export async function startCohortRecompute(
  dataSource: DataSource,
  principal: Principal,
  request: CohortRecomputeRequest,
  writeIntent: CohortIntentWriter,
): Promise<{ slug: string }> {
  const orgId = principal.effectiveOrgId
  const window = await resolveWindow(dataSource, orgId, request)
  const holder = generateSlug()
  const runSlug = generateSlug()
  const fromIso = calendarMonthToIsoMonth(window.from)
  const toIso = calendarMonthToIsoMonth(window.to)
  const acquired = await acquireCohortRecomputeLock(dataSource, orgId, holder)
  if (!acquired) throw new CohortRecomputeConflictError()

  const identity = identityFromPrincipal(principal)
  const details = await runDetails(dataSource, runSlug, orgId, fromIso, toIso)
  const now = await cohortRecomputeInstant(dataSource)
  let intentWritten = false
  try {
    await closeReplacedPending(dataSource, orgId, now)
    await writeIntent(orgId, details)
    intentWritten = true
    await insertCohortRecomputeWork(dataSource, {
      slug: runSlug,
      orgId,
      requestedByUserId: principal.homeUserId,
      availableAt: now,
      payload: payloadFromRun(holder, identity, details),
    })
    return { slug: runSlug }
  } catch (err) {
    await releaseCohortRecomputeLock(dataSource, orgId, holder)
    if (intentWritten) {
      const reason = isMysqlDuplicateKeyError(err) ? 'duplicate_pending' : 'enqueue_failed'
      await writeCohortCompletionIfAbsent(dataSource, orgId, identity, {
        ...details,
        outcome: 'failed',
        reason,
        monthsVisited: 0,
        rowsDeleted: 0,
        rowsInserted: 0,
      }).catch((auditErr: unknown) => {
        const name = auditErr instanceof Error ? auditErr.name : 'Error'
        console.error(
          `[cohort-recompute] org=${orgId} run=${runSlug} completion-audit-failed name=${name}`,
        )
      })
    }
    if (isMysqlDuplicateKeyError(err)) throw new CohortRecomputeConflictError()
    throw err
  }
}

async function closeReplacedPending(
  dataSource: DataSource,
  orgId: number,
  now: Date,
): Promise<void> {
  const replaced = await failPendingCohortRecompute(dataSource, orgId, now)
  if (replaced == null) return
  const payload = parseCohortPayload(replaced.payload)
  if (payload == null || payload.runSlug !== replaced.slug) return
  const failed = failedCompletionFromPayload(payload, orgId, 'lock_expired_before_start')
  await writeCohortCompletionIfAbsent(dataSource, orgId, failed.identity, failed.completion)
}
