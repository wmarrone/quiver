/**
 * Sage allowlist republish. Concatenates billing-five split slices into
 * partners/sage/outbound/input/. Does not write CDR facts.
 *
 * Local:
 *   pnpm --filter @quiver/api sage-publish:run
 *
 * ECS (15-minute catch-up):
 *   node dist/jobs/sage-publish/run.js
 */
import 'dotenv/config'
import 'reflect-metadata'
import { S3Client } from '@aws-sdk/client-s3'
import { AppDataSource } from '../../db/data-source'
import {
  getAwsRegion,
  getEnvName,
  getFileRelayBackend,
  getFileRelayBucket,
  getFileRelayRoot,
} from '../../config/env'
import { createFileRelayStore } from '../../services/cdr/sunoSplit/createFileRelayStore'
import { runSagePublishJob } from '../../services/cdr/sagePublish/sagePublishJob'
import { runWithJobHeartbeat } from '../../services/jobs/jobHeartbeat'
import {
  acquireSagePublishLease,
  releaseSagePublishLease,
  renewSagePublishLease,
  SAGE_PUBLISH_LEASE_RENEW_MS,
} from '../../services/cdr/sagePublish/sagePublishLease'

let lockHolder: string | null = null
let stopRequested = false
let lostLease = false

function requestStop(signal: string): void {
  if (stopRequested) return
  stopRequested = true
  console.log(
    `[sage-publish] Received ${signal}; finishing current kind, then releasing so the next tick can resume`,
  )
}

async function main(): Promise<void> {
  process.on('SIGINT', () => {
    requestStop('SIGINT')
  })
  process.on('SIGTERM', () => {
    requestStop('SIGTERM')
  })

  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')
  const bucket = getFileRelayBucket()
  const backend = getFileRelayBackend()
  const root = getFileRelayRoot()
  const holderId = `sage-publish-${process.pid}-${Date.now()}`

  console.log(
    backend === 'fs'
      ? `[sage-publish] env=${getEnvName()} db=${dbName} bucket=${bucket} backend=${backend} root=${root}`
      : `[sage-publish] env=${getEnvName()} db=${dbName} bucket=${bucket} backend=${backend}`,
  )

  const acquired = await acquireSagePublishLease(AppDataSource, holderId)
  if (!acquired) {
    console.log('[sage-publish] lease held elsewhere; exit 0')
    await AppDataSource.destroy()
    return
  }
  lockHolder = holderId

  const renewTimer = setInterval(() => {
    void renewSagePublishLease(AppDataSource, holderId)
      .then((ok) => {
        if (!ok) {
          lostLease = true
          stopRequested = true
          console.error('[sage-publish] lost lease on renew; stopping after current kind')
        }
      })
      .catch((err: unknown) => {
        lostLease = true
        stopRequested = true
        console.error('[sage-publish] lease renew error; stopping after current kind', err)
      })
  }, SAGE_PUBLISH_LEASE_RENEW_MS)
  renewTimer.unref()

  try {
    await runWithJobHeartbeat(AppDataSource, 'sage_publish', async () => {
      const s3 = backend === 's3' ? new S3Client({ region: getAwsRegion() }) : undefined
      const result = await runSagePublishJob({
        dataSource: AppDataSource,
        store: createFileRelayStore({
          backend,
          envName: getEnvName(),
          bucket,
          root,
          s3,
        }),
        shouldStop: () => stopRequested || lostLease,
      })
      const counts = result.outcomes.reduce(
        (acc, o) => {
          acc[o.action] += 1
          return acc
        },
        { skipped_empty: 0, skipped_fingerprint: 0, put: 0, failed: 0 },
      )
      console.log(
        `[sage-publish] holder=${holderId} put=${counts.put} failed=${counts.failed} fingerprintSkip=${counts.skipped_fingerprint} omit=${counts.skipped_empty}`,
      )
      if (counts.failed > 0) {
        process.exitCode = 1
      }
      return {
        outcome: counts.failed > 0 ? 'failed' : 'ok',
        counts,
        ...(counts.failed > 0 ? { errorCode: 'sage_publish_failed' } : {}),
      }
    })
  } finally {
    clearInterval(renewTimer)
    if (lockHolder != null && !lostLease) {
      await releaseSagePublishLease(AppDataSource, lockHolder)
      lockHolder = null
    }
    await AppDataSource.destroy()
  }
  console.log('[sage-publish] Done.')
}

void main().catch((err: unknown) => {
  console.error('[sage-publish] Failed:', err)
  const holder = lockHolder
  lockHolder = null
  const close = async (): Promise<void> => {
    if (AppDataSource.isInitialized) {
      if (holder != null && !lostLease) {
        await releaseSagePublishLease(AppDataSource, holder)
      }
      await AppDataSource.destroy()
    }
  }
  void close()
    .catch((shutdownErr: unknown) => {
      console.error('[sage-publish] Shutdown error', shutdownErr)
    })
    .finally(() => {
      process.exit(1)
    })
})
