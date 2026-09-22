import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3'
import type { Readable } from 'node:stream'
import { archiveInboundS3Key, SUNO_INBOUND_PREFIX, isSunoInboundKey } from '@quiver/types'
import { assertNotInboundPut } from './refuseInboundPut'
import { assertArchiveGetKey, assertSplitGetKey } from './assertSplitGetKey'
import type { SunoInboundInboxMeta, SunoInboundObjectMeta, SunoSplitObjectStore } from './sunoSplitPorts'

export function encodeS3CopySource(bucket: string, key: string, versionId?: string): string {
  const encodedKey = key
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')
  const source = `${bucket}/${encodedKey}`
  if (versionId == null || versionId.length === 0) return source
  return `${source}?versionId=${encodeURIComponent(versionId)}`
}

export function isGoneS3Error(err: unknown): boolean {
  if (err == null || typeof err !== 'object') return false
  const name = 'name' in err ? String(err.name) : ''
  if (name === 'NoSuchKey' || name === 'NotFound' || name === 'NoSuchVersion') return true
  const meta = (err as { $metadata?: { httpStatusCode?: number } }).$metadata
  return meta?.httpStatusCode === 404
}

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
          // Live inbox only (failed/parked/incomplete + tonight), not 90-day history.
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

    async listInboundInbox(): Promise<SunoInboundInboxMeta[]> {
      const out: SunoInboundInboxMeta[] = []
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
          if (!isSunoInboundKey(obj.Key) || !obj.Key.toLowerCase().endsWith('.csv')) continue
          if (obj.LastModified == null || obj.Size == null) continue
          out.push({
            key: obj.Key,
            lastModified: obj.LastModified,
            size: obj.Size,
            versionId: null,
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

    async getObjectStreamByKey(key: string, claimedPracticeId: string) {
      assertSplitGetKey(key, claimedPracticeId)
      const res = await s3.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
        }),
      )
      if (res.Body == null) {
        throw new Error(`suno-split: empty body key=${key}`)
      }
      return {
        body: res.Body as Readable,
        contentLength: res.ContentLength ?? null,
      }
    },

    async getArchiveObjectStreamByKey(key: string) {
      assertArchiveGetKey(key)
      const res = await s3.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
        }),
      )
      if (res.Body == null) {
        throw new Error(`suno-split: empty archive body key=${key}`)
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

    async archiveInboundObject(key: string, versionId: string): Promise<void> {
      if (versionId.length === 0) {
        throw new Error('suno-split: archive versionId is required')
      }
      if (!isSunoInboundKey(key)) {
        throw new Error(`suno-split: archive source is not inbound key=${key}`)
      }
      const destKey = archiveInboundS3Key({ sourceKey: key, versionId })
      try {
        await s3.send(
          new CopyObjectCommand({
            Bucket: bucket,
            Key: destKey,
            CopySource: encodeS3CopySource(bucket, key, versionId),
          }),
        )
      } catch (err) {
        if (isGoneS3Error(err)) return
        throw err
      }

      let currentVersionId: string | undefined
      try {
        const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
        currentVersionId = head.VersionId
      } catch (err) {
        if (isGoneS3Error(err)) return
        throw err
      }

      try {
        if (currentVersionId == null || currentVersionId === versionId) {
          await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
        } else {
          await s3.send(
            new DeleteObjectCommand({
              Bucket: bucket,
              Key: key,
              VersionId: versionId,
            }),
          )
        }
      } catch (err) {
        if (isGoneS3Error(err)) return
        throw err
      }
    },
  }
}
