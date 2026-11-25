import { AddTagsToResourceCommand, type RDSClient } from '@aws-sdk/client-rds'
import { logInfo } from '../log.js'
import type { ProgressFields } from '../measure/progress.js'
import { LEASE, type LeaseConfig } from './leaseConfig.js'

export interface RenewalTarget {
  rds: RDSClient
  clusterArn: string
  instanceArn: string
  runId: string
  cloneId: string
  config?: LeaseConfig
  now?: () => Date
  /** Latest page progress. Omitted fields stay off the lease line. */
  progress?: () => Partial<ProgressFields> | undefined
}

/**
 * Renews this run's cluster and instance ttl. A missed renewal is logged and does not fail the run.
 * The timer starts when the caller says the restore call has returned, and stops in finishRun.
 */
export function startLeaseRenewal(target: RenewalTarget): () => void {
  const config = target.config ?? LEASE
  let misses = 0
  let timer: ReturnType<typeof setInterval> | undefined
  const renew = (): void => {
    const now = target.now?.() ?? new Date()
    const until = new Date(now.getTime() + config.leaseMaxMs).toISOString()
    void tag(target, until)
      .then(() => {
        misses = 0
        const current = target.progress?.()
        logInfo('lease renewed', {
          runId: target.runId,
          cloneId: target.cloneId,
          until,
          ...(current?.phase === undefined ? {} : { phase: current.phase }),
          ...(current?.table === undefined ? {} : { table: current.table }),
          ...(current?.rows_done === undefined ? {} : { rows_done: current.rows_done }),
          ...(current?.rows_total === undefined ? {} : { rows_total: current.rows_total }),
          ...(current?.rows_per_s === undefined ? {} : { rows_per_s: current.rows_per_s }),
        })
      })
      .catch(() => {
        misses += 1
        logInfo('lease renewal missed', {
          runId: target.runId,
          cloneId: target.cloneId,
          misses,
        })
      })
  }
  timer = setInterval(renew, config.renewMs)
  if (typeof timer.unref === 'function') timer.unref()
  return () => {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
  }
}

async function tag(target: RenewalTarget, until: string): Promise<void> {
  const tags = [{ Key: 'quiver:ttl', Value: until }]
  await target.rds.send(
    new AddTagsToResourceCommand({ ResourceName: target.clusterArn, Tags: tags }),
  )
  await target.rds.send(
    new AddTagsToResourceCommand({ ResourceName: target.instanceArn, Tags: tags }),
  )
}
