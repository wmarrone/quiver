import { Upload } from '@aws-sdk/lib-storage'
import type { Readable } from 'node:stream'
import type { S3Client } from '@aws-sdk/client-s3'

/**
 * Multipart upload of the pack stream. SSE-KMS uses the central CMK passed in
 * (never a hardcoded key id). IAM: s3:PutObject, AbortMultipartUpload,
 * ListMultipartUploadParts on packs/*, and kms via s3 with kms:ViaService.
 */
export interface StartedUpload {
  done: Promise<void>
  abort: () => Promise<void>
}

export function startUpload(
  client: S3Client,
  bucket: string,
  key: string,
  body: Readable,
  kmsKeyId: string,
): StartedUpload {
  const upload = new Upload({
    client,
    params: {
      Bucket: bucket,
      Key: key,
      Body: body,
      ServerSideEncryption: 'aws:kms',
      SSEKMSKeyId: kmsKeyId,
    },
  })
  return {
    done: upload.done().then(() => undefined),
    abort: () => upload.abort(),
  }
}

export async function uploadStream(
  client: S3Client,
  bucket: string,
  key: string,
  body: Readable,
  kmsKeyId: string,
): Promise<void> {
  await startUpload(client, bucket, key, body, kmsKeyId).done
}
