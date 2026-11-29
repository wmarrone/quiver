/**
 * Hourly document reaper.
 *
 * ECS: node dist/jobs/document-reaper/run.js
 */
import { config as loadDotenv } from 'dotenv'
import 'reflect-metadata'
import { S3Client } from '@aws-sdk/client-s3'
import { AppDataSource } from '../../db/data-source'
import { getAwsRegion } from '../../config/env'
import { createDocumentStorageService } from '../../services/documents/DocumentStorageService'
import { runDocumentReaper } from '../../services/documents/documentReaper'
import { pruneOldJobRuns, runWithJobHeartbeat } from '../../services/jobs/jobHeartbeat'
import { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'

if (process.env.NODE_ENV !== 'production') {
  loadDotenv()
}

async function main(): Promise<void> {
  await AppDataSource.initialize()
  try {
    await runWithJobHeartbeat(AppDataSource, 'document_reaper', async () => {
      const settings = new PlatformSettingsService(AppDataSource)
      const enabled = await settings.getDocumentsReaperEnabled()
      const storage = createDocumentStorageService(new S3Client({ region: getAwsRegion() }))
      await runDocumentReaper(AppDataSource, storage, enabled)
      const prunedJobRuns = await pruneOldJobRuns(AppDataSource, 90)
      console.log(
        JSON.stringify({
          event: 'document_reaper',
          outcome: enabled ? 'ran' : 'paused',
          prunedJobRuns,
        }),
      )
      return {
        outcome: 'ok',
        counts: { enabled: enabled ? 1 : 0, prunedJobRuns },
      }
    })
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  }
}

void main().catch((err: unknown) => {
  const name = err instanceof Error ? err.name : 'Error'
  console.error(JSON.stringify({ event: 'document_reaper', outcome: 'failed', error: name }))
  process.exit(1)
})
