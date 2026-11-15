/**
 * Test-environment smoke for presigned document POST and pinned GET.
 * Prints status codes and whether bytes matched. Does not print URLs.
 *
 * Uses DocumentStorageService, the same presign paths as the API.
 * Requires DOCUMENTS_BUCKET_NAME and AWS credentials. Exits 0 when the bucket
 * name is unset so a local checkout can import the file without calling S3.
 */
import { S3Client } from '@aws-sdk/client-s3'
import { createDocumentStorageService } from '../src/services/documents/DocumentStorageService'
import { postForm, runDocumentPresignSmoke } from '../src/services/documents/documentPresignSmoke'

async function main(): Promise<void> {
  const bucket = process.env.DOCUMENTS_BUCKET_NAME
  if (bucket == null || bucket.length === 0) {
    console.log(JSON.stringify({ label: 'skipped', status: 0 }))
    return
  }
  const storage = createDocumentStorageService(new S3Client({ region: process.env.AWS_REGION }))
  const code = await runDocumentPresignSmoke(
    storage,
    postForm,
    async (url) => {
      const response = await fetch(url)
      return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) }
    },
    `org/smoke/${Date.now()}`,
  )
  if (code !== 0) process.exitCode = code
}

void main().catch((err: unknown) => {
  const name = err instanceof Error ? err.name : 'Error'
  console.error(JSON.stringify({ label: 'failed', error: name }))
  process.exit(1)
})
