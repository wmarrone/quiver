import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3'
import type { Readable } from 'node:stream'
import { SUNO_INBOUND_PREFIX, isSunoInboundKey } from '@quiver/types'
import { assertNotInboundPut } from './refuseInboundPut'
import type { SunoInboundObjectMeta, SunoSplitObjectStore } from './sunoSplitPorts'

export function createSunoSplitS3Store(opts: {
  s3: S3Client
  bucket: string
}): SunoSplitObjectStore {
  const { s3, bucket } = opts

  return {
    async listInboundCsvs(): Promise<SunoInboundObjectMeta[]> {
      const out: SunoInboundObjectMeta[] = []
      let token: string | undefined
      do {
        const page = await s3.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: SUNO_INBOUND_PREFIX,
            ContinuationToken: token,
          }),
        )
        for (const obj of page.Contents ?? []) {
          if (obj.Key == null) continue
          if (!isSunoInboundKey(obj.Key)) continue
          // R0.5: Head the current version rather than ListObjectVersions.
          const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: obj.Key }))
          const versionId = head.VersionId
          if (versionId == null || versionId.length === 0) {
            console.log(`[suno-split] skip key=${obj.Key} reason=missing-version-id`)
            continue
          }
          if (head.LastModified == null || head.ContentLength == null) {
            console.log(`[suno-split] skip key=${obj.Key} reason=incomplete-head`)
            continue
          }
          out.push({
            key: obj.Key,
            lastModified: head.LastModified,
            size: head.ContentLength,
            versionId,
          })
        }
        token = page.IsTruncated === true ? page.NextContinuationToken : undefined
      } while (token != null)
      return out
    },

    async getObjectStream(key: string, versionId: string) {
      if (versionId.length === 0) {
        throw new Error('suno-split: VersionId is required for inbound Get')
      }
      const res = await s3.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          VersionId: versionId,
        }),
      )
      if (res.Body == null) {
        throw new Error(`suno-split: empty body key=${key} version=${versionId}`)
      }
      return {
        body: res.Body as Readable,
        contentLength: res.ContentLength ?? null,
      }
    },

    async putObject(key: string, body: Readable, contentLength: number): Promise<void> {
      assertNotInboundPut(key)
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentLength: contentLength,
          ContentType: 'text/csv',
        }),
      )
    },
  }
}
