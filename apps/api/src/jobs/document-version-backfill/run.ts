/**
 * One-shot pin of stored documents that have no version id.
 * Leaves version_swept_at null so the stray-version sweep treats them like new uploads.
 *
 * ECS: node dist/jobs/document-version-backfill/run.js
 */
import { config as loadDotenv } from 'dotenv'
import 'reflect-metadata'
import { S3Client } from '@aws-sdk/client-s3'
import { AppDataSource } from '../../db/data-source'
import { getAwsRegion } from '../../config/env'
import { createDocumentStorageService } from '../../services/documents/DocumentStorageService'
import { backfillDocumentVersions } from '../../services/documents/documentVersionBackfill'

if (process.env.NODE_ENV !== 'production') {
  loadDotenv()
}

async function main(): Promise<void> {
  await AppDataSource.initialize()
  try {
    const storage = createDocumentStorageService(new S3Client({ region: getAwsRegion() }))
    const result = await backfillDocumentVersions(AppDataSource, storage)
    console.log(
      JSON.stringify({
        event: 'document_version_backfill',
        pinned: result.pinned,
        mismatches: result.mismatches.length,
      }),
    )
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  }
}

void main().catch((err: unknown) => {
  const name = err instanceof Error ? err.name : 'Error'
  console.error(
    JSON.stringify({ event: 'document_version_backfill', outcome: 'failed', error: name }),
  )
  process.exit(1)
})
