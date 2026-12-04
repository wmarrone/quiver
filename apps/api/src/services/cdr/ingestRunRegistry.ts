import type { DataSource, FindOptionsWhere } from 'typeorm'
import { Not } from 'typeorm'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { VISIT_DAY_INTAKE_SOURCE_REF } from './staleIngestRuns'

export { VISIT_DAY_INTAKE_SOURCE_REF }

/**
 * Single shared live-org-ingest blocking predicate (QVR-221, Bob item 2).
 * Excludes Lane B (`suno-visit-day-intake`) so visit-day intake runs never
 * block scheduled harvests, attended Sync Now, or connection UI status.
 */
export function orgIngestBlockingWhere(orgId: number): FindOptionsWhere<CdrIngestionRun> {
  return {
    orgId,
    status: 'running',
    sourceRef: Not(VISIT_DAY_INTAKE_SOURCE_REF),
  }
}

export async function hasLiveOrgIngestRun(dataSource: DataSource, orgId: number): Promise<boolean> {
  const count = await dataSource.getRepository(CdrIngestionRun).count({
    where: orgIngestBlockingWhere(orgId),
  })
  return count > 0
}

export type InFlightIngestHandle = {
  runId: string
  orgId: number
  sourceRef: string
}

/** Thrown when a new ingest is refused because the process is shutting down. */
export class IngestAcceptingClosedError extends Error {
  constructor() {
    super('Ingest is not accepting new work (process shutting down)')
    this.name = 'IngestAcceptingClosedError'
  }
}

/** Thrown when the org already has a `running` ingestion run. */
export class OrgIngestBusyError extends Error {
  constructor(orgId: number) {
    super(`Organization ${orgId} already has an ingest run in progress`)
    this.name = 'OrgIngestBusyError'
  }
}

let acceptingNewIngest = true
const inFlight = new Map<string, InFlightIngestHandle>()

export function isAcceptingNewIngest(): boolean {
  return acceptingNewIngest
}

export function stopAcceptingNewIngest(): void {
  acceptingNewIngest = false
}

/** Test-only: reset module state between vitest cases. */
export function resetIngestRunRegistryForTests(): void {
  acceptingNewIngest = true
  inFlight.clear()
}

export function assertAcceptingNewIngest(): void {
  if (!acceptingNewIngest) {
    throw new IngestAcceptingClosedError()
  }
}

export function registerInFlightIngest(handle: InFlightIngestHandle): void {
  inFlight.set(handle.runId, handle)
}

export function unregisterInFlightIngest(runId: string): void {
  inFlight.delete(runId)
}

export function listInFlightIngests(): readonly InFlightIngestHandle[] {
  return [...inFlight.values()]
}

/**
 * Mark every registered in-flight run as `interrupted` before the DB connection
 * is closed. Best-effort: a failed update still proceeds with shutdown.
 */
export async function interruptInFlightIngests(dataSource: DataSource): Promise<number> {
  const handles = listInFlightIngests()
  if (handles.length === 0) return 0
  if (!dataSource.isInitialized) {
    inFlight.clear()
    return 0
  }

  const runRepo = dataSource.getRepository(CdrIngestionRun)
  const finishedAt = new Date()
  let marked = 0
  for (const handle of handles) {
    try {
      const result = await runRepo.update(
        { id: handle.runId, status: 'running' },
        {
          status: 'interrupted',
          finishedAt,
          errorsSummary: {
            interrupted_reason: 'process_shutdown',
          },
        },
      )
      if ((result.affected ?? 0) > 0) marked += 1
    } catch (err) {
      console.error('Failed to mark ingest run interrupted', {
        runId: handle.runId,
        orgId: handle.orgId,
        err,
      })
    } finally {
      inFlight.delete(handle.runId)
    }
  }
  return marked
}

export async function assertNoRunningIngestForOrg(
  dataSource: DataSource,
  orgId: number,
): Promise<void> {
  const existing = await dataSource.getRepository(CdrIngestionRun).findOne({
    where: orgIngestBlockingWhere(orgId),
    select: { id: true },
  })
  if (existing != null) {
    throw new OrgIngestBusyError(orgId)
  }
}

/**
 * Launch background ingest work with registry tracking.
 * When `awaitCompletion` is true, resolves after the work settles (success or failure).
 */
export async function launchIngestWork(opts: {
  run: Pick<CdrIngestionRun, 'id' | 'orgId' | 'sourceRef'>
  awaitCompletion: boolean
  work: () => Promise<void>
  onUnhandledError: (err: unknown) => void
}): Promise<void> {
  const handle: InFlightIngestHandle = {
    runId: opts.run.id,
    orgId: opts.run.orgId,
    sourceRef: opts.run.sourceRef,
  }
  registerInFlightIngest(handle)

  const tracked = opts.work().finally(() => {
    unregisterInFlightIngest(handle.runId)
  })

  if (opts.awaitCompletion) {
    await tracked
    return
  }

  void tracked.catch(opts.onUnhandledError)
}
