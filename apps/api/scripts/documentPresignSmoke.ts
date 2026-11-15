/**
 * Test-environment smoke for presigned document POST and pinned GET.
 * Prints status codes and whether bytes matched. Does not print URLs.
 *
 * Requires DOCUMENTS_BUCKET_NAME and AWS credentials. Exits 0 when the bucket
 * name is unset so a local checkout can import the file without calling S3.
 */
import { S3Client } from '@aws-sdk/client-s3'
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3'
import { createPresignedPost } from '@aws-sdk/s3-presigned-post'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])

function log(status: number, label: string, equal?: boolean): void {
  const bytes = equal == null ? '' : equal ? ' equal' : ' differ'
  console.log(JSON.stringify({ label, status, bytes: bytes.trim() || undefined }))
}

async function postForm(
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

async function main(): Promise<void> {
  const bucket = process.env.DOCUMENTS_BUCKET_NAME
  if (bucket == null || bucket.length === 0) {
    console.log(JSON.stringify({ label: 'skipped', status: 0 }))
    return
  }
  const s3 = new S3Client({ region: process.env.AWS_REGION ?? 'us-east-2' })
  const key = `org/smoke/${Date.now()}`
  const declared = PDF.byteLength
  const signed = await createPresignedPost(s3, {
    Bucket: bucket,
    Key: key,
    Expires: 60,
    Fields: { key, 'Content-Type': 'application/pdf' },
    Conditions: [
      ['eq', '$key', key],
      ['eq', '$Content-Type', 'application/pdf'],
      ['content-length-range', declared, declared],
    ],
  })
  const tooBig = await postForm(
    signed.url,
    signed.fields,
    new Uint8Array(declared + 1),
    'application/pdf',
  )
  log(tooBig, 'oversize')
  const wrongType = await postForm(
    signed.url,
    { ...signed.fields, 'Content-Type': 'image/png' },
    PDF,
    'image/png',
  )
  log(wrongType, 'wrong-type')
  const ok = await postForm(signed.url, signed.fields, PDF, 'application/pdf')
  log(ok, 'pdf-post')
  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
  log(head.$metadata.httpStatusCode ?? 0, 'head')
  const ranged = await s3.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      VersionId: head.VersionId,
      Range: 'bytes=0-4',
    }),
  )
  log(ranged.$metadata.httpStatusCode ?? 0, 'ranged-get')
  const getUrl = await getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      VersionId: head.VersionId,
      ResponseContentDisposition: 'attachment; filename="smoke.pdf"',
      ResponseContentType: 'application/pdf',
    }),
    { expiresIn: 60 },
  )
  const downloaded = await fetch(getUrl)
  const body = new Uint8Array(await downloaded.arrayBuffer())
  log(
    downloaded.status,
    'presigned-get',
    body.every((byte, index) => byte === PDF[index]) && body.byteLength === PDF.byteLength,
  )
  const pngKey = `${key}-png`
  const pngSigned = await createPresignedPost(s3, {
    Bucket: bucket,
    Key: pngKey,
    Expires: 60,
    Fields: { key: pngKey, 'Content-Type': 'image/png' },
    Conditions: [
      ['eq', '$key', pngKey],
      ['eq', '$Content-Type', 'image/png'],
      ['content-length-range', PNG.byteLength, PNG.byteLength],
    ],
  })
  const pngStatus = await postForm(pngSigned.url, pngSigned.fields, PNG, 'image/png')
  log(pngStatus, 'png-post')
  if (tooBig < 400 || wrongType < 400 || ok >= 400 || downloaded.status !== 200) {
    process.exitCode = 1
  }
}

void main().catch((err: unknown) => {
  const name = err instanceof Error ? err.name : 'Error'
  console.error(JSON.stringify({ label: 'failed', error: name }))
  process.exit(1)
})
