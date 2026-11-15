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
import type { DocumentStorageService } from '../src/services/documents/DocumentStorageService'

const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])

type SmokeStorage = Pick<DocumentStorageService, 'presignPost' | 'presignGet' | 'headObject'>

function log(status: number, label: string, equal?: boolean): void {
  const bytes = equal == null ? '' : equal ? ' equal' : ' differ'
  console.log(JSON.stringify({ label, status, bytes: bytes.trim() || undefined }))
}

export async function postForm(
  url: string,
  fields: Record<string, string>,
  bytes: Uint8Array,
  contentType: string,
): Promise<number> {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.append(name, value)
  form.append('file', new Blob([bytes], { type: contentType }), 'file')
  const response = await fetch(url, { method: 'POST', body: form })
  return response.status
}

async function roundTrip(
  storage: SmokeStorage,
  post: typeof postForm,
  get: (url: string) => Promise<{ status: number; bytes: Uint8Array }>,
  key: string,
  contentType: string,
  bytes: Uint8Array,
  label: string,
): Promise<boolean> {
  const signed = await storage.presignPost(key, contentType, bytes.byteLength)
  const posted = await post(signed.url, signed.fields, bytes, contentType)
  log(posted, `${label}-post`)
  const head = await storage.headObject(key)
  log(head.exists ? 200 : 404, `${label}-head`)
  if (head.versionId == null) return false
  const downloadUrl = await storage.presignGet(key, `${label}.bin`, {
    disposition: 'attachment',
    contentType,
    versionId: head.versionId,
    expiresIn: 60,
  })
  const downloaded = await get(downloadUrl)
  const equal =
    downloaded.bytes.byteLength === bytes.byteLength &&
    downloaded.bytes.every((byte, index) => byte === bytes[index])
  log(downloaded.status, `${label}-get`, equal)
  return posted < 400 && downloaded.status === 200 && equal
}

/** 0 when both files match. 1 when a post is accepted wrongly or any byte differs. */
export async function runDocumentPresignSmoke(
  storage: SmokeStorage,
  post: typeof postForm,
  get: (url: string) => Promise<{ status: number; bytes: Uint8Array }>,
  keyPrefix: string,
): Promise<number> {
  const pdfPost = await storage.presignPost(keyPrefix, 'application/pdf', PDF.byteLength)
  const tooBig = await post(
    pdfPost.url,
    pdfPost.fields,
    new Uint8Array(PDF.byteLength + 1),
    'application/pdf',
  )
  log(tooBig, 'oversize')
  const wrongType = await post(
    pdfPost.url,
    { ...pdfPost.fields, 'Content-Type': 'image/png' },
    PDF,
    'image/png',
  )
  log(wrongType, 'wrong-type')
  const pdfOk = await roundTrip(storage, post, get, keyPrefix, 'application/pdf', PDF, 'pdf')
  const pngOk = await roundTrip(storage, post, get, `${keyPrefix}-png`, 'image/png', PNG, 'png')
  if (tooBig < 400 || wrongType < 400 || !pdfOk || !pngOk) return 1
  return 0
}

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
