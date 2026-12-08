import { CDR_IMPORT_MECHANISM_BY_KEY, generateSlug } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import {
  auditScheduledHarvestOrgTerminals,
  type ScheduledHarvestOrgAuditRow,
} from '../eligibleAutoSyncConnections'
import { registerInFlightIngest } from '../ingestRunRegistry'
import { VISIT_WINDOW_LOG_PREFIX } from './constants'

const API_HARVEST_MECHANISM = CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code

/**
 * Propagates aborts from `parent` to `child` and returns a disposer to detach the listener.
 * Shared by Lane A (`candidatePool.ts`) and Lane B (`visitDayIntakePull.ts`) (Bob SF4).
 */
export function linkAbortSignal(parent: AbortSignal, child: AbortController): () => void {
  const onAbort = () => {
    if (!child.signal.aborted) child.abort(parent.reason)
  }
  if (parent.aborted) {
    onAbort()
    return () => {}
  }
  parent.addEventListener('abort', onAbort, { once: true })
  return () => {
    parent.removeEventListener('abort', onAbort)
  }
}

export async function startVisitWindowOrgRun(
  dataSource: DataSource,
  opts: {
    readonly orgId: number
    readonly ehrSystem: number | null
    readonly sourceRef: string
    readonly startedAt: Date
  },
): Promise<CdrIngestionRun> {
  const runRepo = dataSource.getRepository(CdrIngestionRun)
  const run = await runRepo.save(
    runRepo.create({
      slug: generateSlug(),
      orgId: opts.orgId,
      ehrSystem: opts.ehrSystem,
      sourceRef: opts.sourceRef,
      importMechanism: API_HARVEST_MECHANISM,
      actorUserId: null,
      status: 'running',
      startedAt: opts.startedAt,
      recordsSeen: 0,
      recordsWritten: 0,
      recordsSkipped: 0,
    }),
  )
  registerInFlightIngest({ runId: run.id, orgId: opts.orgId, sourceRef: opts.sourceRef })
  return run
}

export async function touchVisitWindowOrgRunHeartbeat(
  dataSource: DataSource,
  runId: string,
  now: Date,
): Promise<void> {
  await dataSource
    .getRepository(CdrIngestionRun)
    .update({ id: runId, status: 'running' }, { updatedAt: now })
}

export async function finishVisitWindowOrgRun(
  dataSource: DataSource,
  runId: string,
  outcome:
    | {
        readonly status: 'succeeded'
        readonly finishedAt: Date
        readonly recordsSeen: number
        readonly recordsWritten: number
        readonly recordsSkipped: number
      }
    | {
        readonly status: 'interrupted' | 'failed'
        readonly finishedAt: Date
        readonly errorsSummary: Record<string, unknown>
      },
): Promise<void> {
  const runRepo = dataSource.getRepository(CdrIngestionRun)
  if (outcome.status === 'succeeded') {
    await runRepo.update(
      { id: runId },
      {
        status: 'succeeded',
        finishedAt: outcome.finishedAt,
        recordsSeen: outcome.recordsSeen,
        recordsWritten: outcome.recordsWritten,
        recordsSkipped: outcome.recordsSkipped,
      },
    )
    return
  }
  await runRepo.update(
    { id: runId, status: 'running' },
    {
      status: outcome.status,
      finishedAt: outcome.finishedAt,
      errorsSummary: outcome.errorsSummary as never,
    },
  )
}

export async function emitVisitWindowOrgTerminalAudit(
  dataSource: DataSource,
  row: ScheduledHarvestOrgAuditRow,
): Promise<void> {
  await auditScheduledHarvestOrgTerminals(dataSource, [row], {
    logPrefix: VISIT_WINDOW_LOG_PREFIX,
  })
}
