/**
 * Background work queue entrypoint.
 *
 * Local:
 *   pnpm --filter @quiver/api work-queue:run
 *
 * ECS (EventBridge Scheduler):
 *   node dist/jobs/work-queue/run.js
 */
import 'dotenv/config'
import 'reflect-metadata'
import { KMSClient } from '@aws-sdk/client-kms'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { AppDataSource } from '../../db/data-source'
import { getAppFieldsKmsKeyArn, getAwsRegion, getEnvName } from '../../config/env'
import { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import { SecretsLoader } from '../../services/secrets/SecretsLoader'
import { runWithJobHeartbeat } from '../../services/jobs/jobHeartbeat'
import { runWorkQueueTick, shutdownWorkQueue } from '../../services/workQueue/runWorkQueueTick'

let holderId: string | null = null
let shuttingDown = false

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[work-queue] Received ${signal}, recording in-flight work…`)
  try {
    if (AppDataSource.isInitialized && holderId != null) {
      await shutdownWorkQueue(AppDataSource, holderId)
    }
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  } catch (err) {
    console.error('[work-queue] Shutdown error', err)
    process.exit(1)
  }
  process.exit(0)
}

async function main(): Promise<void> {
  process.on('SIGINT', () => {
    void shutdown('SIGINT')
  })
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM')
  })

  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')
  holderId = `work-queue-${process.pid}-${Date.now()}`
  const region = getAwsRegion()
  const secrets = new SecretsLoader(new SecretsManagerClient({ region }))
  const encryptedFields = new EncryptedFieldService({
    kms: new KMSClient({ region }),
    keyArn: getAppFieldsKmsKeyArn(),
    env: getEnvName(),
  })
  console.log(`[work-queue] env=${getEnvName()} db=${dbName} holder=${holderId}`)

  await runWithJobHeartbeat(AppDataSource, 'work_queue', async () => {
    await runWorkQueueTick({
      dataSource: AppDataSource,
      platformSettings: new PlatformSettingsService(AppDataSource),
      secrets,
      encryptedFields,
      holderId: holderId!,
    })
    return { outcome: 'ok' }
  })

  console.log('[work-queue] Done.')
  holderId = null
  await AppDataSource.destroy()
}

void main().catch((err: unknown) => {
  console.error('[work-queue] Failed:', err)
  if (shuttingDown) {
    process.exit(1)
    return
  }
  shuttingDown = true
  void (async () => {
    try {
      if (AppDataSource.isInitialized && holderId != null) {
        await shutdownWorkQueue(AppDataSource, holderId)
      }
    } catch (shutdownErr) {
      console.error('[work-queue] Shutdown error', shutdownErr)
    } finally {
      process.exit(1)
    }
  })()
})
