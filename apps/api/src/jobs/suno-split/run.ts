/**
 * Suno inbound CSV splitter. Writes one practice-filtered CSV per practice_id.
 * Does not import into CDR fact tables.
 *
 * Local:
 *   pnpm --filter @quiver/api suno-split:run
 *
 * ECS (EventBridge Object Created + 15m catch-up):
 *   node dist/jobs/suno-split/run.js
 */
import 'dotenv/config'
import 'reflect-metadata'
import { S3Client } from '@aws-sdk/client-s3'
import { AppDataSource } from '../../db/data-source'
import { getAwsRegion, getEnvName, getFileRelayBucket } from '../../config/env'
import { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import { createSunoSplitLogStore } from '../../services/cdr/sunoSplit/sunoSplitLogStore'
import { createSunoSplitS3Store } from '../../services/cdr/sunoSplit/sunoSplitS3'
import { runSunoSplitJob } from '../../services/cdr/sunoSplit/sunoSplitJob'
import {
  acquireSunoSplitLease,
  releaseSunoSplitLease,
  renewSunoSplitLease,
  SUNO_SPLIT_LEASE_RENEW_MS,
} from '../../services/cdr/sunoSplit/sunoSplitLease'

let lockHolder: string | null = null
let stopRequested = false
let lostLease = false

function requestStop(signal: string): void {
  if (stopRequested) return
  stopRequested = true
  console.log(`[suno-split] Received ${signal}; finishing current object, not releasing lease`)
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
  const holderId = `suno-split-${process.pid}-${Date.now()}`

  console.log(`[suno-split] env=${getEnvName()} db=${dbName} bucket=${bucket}`)

  const acquired = await acquireSunoSplitLease(AppDataSource, holderId)
  if (!acquired) {
    console.log('[suno-split] lease held elsewhere; exit 0')
    await AppDataSource.destroy()
    return
  }
  lockHolder = holderId

  const renewTimer = setInterval(() => {
    void renewSunoSplitLease(AppDataSource, holderId)
      .then((ok) => {
        if (!ok) {
          lostLease = true
          stopRequested = true
          console.error('[suno-split] lost lease on renew; stopping after current object')
        }
      })
      .catch((err: unknown) => {
        lostLease = true
        stopRequested = true
        console.error('[suno-split] lease renew error; stopping after current object', err)
      })
  }, SUNO_SPLIT_LEASE_RENEW_MS)
  renewTimer.unref()

  try {
    const platformSettings = new PlatformSettingsService(AppDataSource)
    const graceHours = await platformSettings.getFileFeedMissingTypeGraceHours()
    const s3 = new S3Client({ region: getAwsRegion() })

    const result = await runSunoSplitJob({
      store: createSunoSplitS3Store({ s3, bucket }),
      log: createSunoSplitLogStore(AppDataSource),
      bucket,
      graceHours,
      shouldStop: () => stopRequested || lostLease,
    })

    const counts = result.outcomes.reduce(
      (acc, o) => {
        acc[o.action] += 1
        return acc
      },
      { skipped: 0, ok: 0, parked: 0, failed: 0 },
    )
    console.log(
      `[suno-split] holder=${holderId} ok=${counts.ok} parked=${counts.parked} failed=${counts.failed} skipped=${counts.skipped} warnings=${result.missingTypeWarnings.length} runErrors=${result.runErrors}`,
    )
    if (result.runErrors > 0) {
      process.exitCode = 1
    }
  } finally {
    clearInterval(renewTimer)
    if (lockHolder != null && !lostLease) {
      await releaseSunoSplitLease(AppDataSource, lockHolder)
      lockHolder = null
    }
    await AppDataSource.destroy()
  }
  console.log('[suno-split] Done.')
}

void main().catch((err: unknown) => {
  console.error('[suno-split] Failed:', err)
  const holder = lockHolder
  lockHolder = null
  const close = async (): Promise<void> => {
    if (AppDataSource.isInitialized) {
      if (holder != null && !lostLease) {
        await releaseSunoSplitLease(AppDataSource, holder)
      }
      await AppDataSource.destroy()
    }
  }
  void close()
    .catch((shutdownErr: unknown) => {
      console.error('[suno-split] Shutdown error', shutdownErr)
    })
    .finally(() => {
      process.exit(1)
    })
})
