import { generateSlug } from '@quiver/types'
import type { Request } from 'express'
import type { DataSource } from 'typeorm'
import { getCommitSha, getEnvName } from '../../config/env'
import type { Principal } from '../../types/principal'
import { assertAuditHook } from '../audit/requireAuditLog'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'
import { calendarMonthToIsoMonth, type CalendarMonth } from './rptProviderHoursService'
import { acquireCohortRecomputeLock, releaseCohortRecomputeLock } from './cohortRecomputeLock'
import {
  writeCohortCompletionIfAbsent,
  writeCohortIntentHttp,
  type CohortAuditIdentity,
  type CohortCompletionDetails,
  type CohortRunDetails,
} from './cohortRecomputeAudit'
import { patientCohortComputationVersion } from './patientCohortComputationVersion'
import { cohortRecomputeNow } from './cohortRecomputeClock'
import {
  failPendingCohortRecompute,
  insertCohortRecomputeWork,
} from '../workQueue/scheduledWorkQueue'
import { cohortRecomputePayloadSchema } from '../workQueue/scheduledWorkPayload'

export class CohortRecomputeConflictError extends Error {
  constructor() {
    super('A recompute is already running for this org.')
    this.name = 'CohortRecomputeConflictError'
  }
}

function wallNow(): Date {
  return cohortRecomputeNow() ?? new Date()
}

function identityFromPrincipal(principal: Principal): CohortAuditIdentity {
  return {
    actorUserId: principal.homeUserId,
    actorOrgId: principal.homeOrgId,
    effectiveOrgId: principal.effectiveOrgId,
    actingAsUserId: principal.actingAsUserId,
  }
}

function runDetails(runSlug: string, orgId: number, from: string, to: string): CohortRunDetails {
  const version = patientCohortComputationVersion()
  return {
    runSlug,
    from,
    to,
    orgId,
    oldVersion: version,
    newVersion: version,
    environment: getEnvName(),
    commitSha: getCommitSha(),
  }
}

async function failedCompletionForRun(
  dataSource: DataSource,
  orgId: number,
  identity: CohortAuditIdentity,
  details: CohortRunDetails,
  reason: string,
): Promise<void> {
  const completion: CohortCompletionDetails = {
    ...details,
    outcome: 'failed',
    reason,
    monthsVisited: 0,
    rowsDeleted: 0,
    rowsInserted: 0,
  }
  await writeCohortCompletionIfAbsent(dataSource, orgId, identity, completion)
}

/**
 * The audit hook is checked before the lock. Then lock, intent, and a plain
 * insert. The lock is released when a later step fails. A held lock returns
 * before either write.
 */
export async function startCohortRecompute(
  dataSource: DataSource,
  req: Request,
  principal: Principal,
  from: CalendarMonth,
  to: CalendarMonth,
): Promise<{ slug: string }> {
  const orgId = principal.effectiveOrgId
  const holder = generateSlug()
  const runSlug = generateSlug()
  const fromIso = calendarMonthToIsoMonth(from)
  const toIso = calendarMonthToIsoMonth(to)
  assertAuditHook(req)
  const acquired = await acquireCohortRecomputeLock(dataSource, orgId, holder)
  if (!acquired) {
    throw new CohortRecomputeConflictError()
  }

  const identity = identityFromPrincipal(principal)
  const details = runDetails(runSlug, orgId, fromIso, toIso)
  let intentWritten = false
  try {
    const replaced = await failPendingCohortRecompute(dataSource, orgId, wallNow())
    if (replaced != null) {
      const parsed = cohortRecomputePayloadSchema.safeParse(replaced.payload)
      if (parsed.success && parsed.data.runSlug === replaced.slug) {
        await writeCohortCompletionIfAbsent(
          dataSource,
          orgId,
          {
            actorUserId: parsed.data.actorUserId,
            actorOrgId: parsed.data.actorOrgId,
            effectiveOrgId: parsed.data.effectiveOrgId,
            actingAsUserId: parsed.data.actingAsUserId,
          },
          {
            runSlug: parsed.data.runSlug,
            from: parsed.data.from,
            to: parsed.data.to,
            orgId,
            oldVersion: parsed.data.oldVersion,
            newVersion: parsed.data.newVersion,
            environment: parsed.data.environment,
            commitSha: parsed.data.commitSha,
            outcome: 'failed',
            reason: 'lock_expired_before_start',
            monthsVisited: 0,
            rowsDeleted: 0,
            rowsInserted: 0,
          },
        )
      }
    }

    await writeCohortIntentHttp(req, principal, orgId, details)
    intentWritten = true
    await insertCohortRecomputeWork(dataSource, {
      slug: runSlug,
      orgId,
      requestedByUserId: principal.homeUserId,
      availableAt: wallNow(),
      payload: {
        lockHolder: holder,
        from: fromIso,
        to: toIso,
        actorUserId: identity.actorUserId,
        actorOrgId: identity.actorOrgId,
        effectiveOrgId: identity.effectiveOrgId,
        actingAsUserId: identity.actingAsUserId,
        oldVersion: details.oldVersion,
        newVersion: details.newVersion,
        environment: details.environment,
        commitSha: details.commitSha,
        runSlug,
      },
    })
    return { slug: runSlug }
  } catch (err) {
    await releaseCohortRecomputeLock(dataSource, orgId, holder)
    if (intentWritten) {
      const reason = isMysqlDuplicateKeyError(err) ? 'duplicate_pending' : 'enqueue_failed'
      await failedCompletionForRun(dataSource, orgId, identity, details, reason).catch(
        (auditErr: unknown) => {
          const name = auditErr instanceof Error ? auditErr.name : 'Error'
          console.error(
            `[cohort-recompute] org=${orgId} run=${runSlug} completion-audit-failed name=${name}`,
          )
        },
      )
    }
    if (isMysqlDuplicateKeyError(err)) {
      throw new CohortRecomputeConflictError()
    }
    throw err
  }
}
