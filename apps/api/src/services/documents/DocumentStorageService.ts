import type { S3Client } from '@aws-sdk/client-s3'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
} from '@aws-sdk/client-s3'
import { Readable } from 'node:stream'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { createPresignedPost } from '@aws-sdk/s3-presigned-post'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { DocumentHostTypeKey, DocumentTypeKey } from '@quiver/types'
import { contentDisposition } from '../../http/contentDisposition'
import { getDocumentsBucketName, getDocumentsUrlTtlSeconds } from '../../config/env'

export type BuildStorageKeyInput = {
  orgSlug: string
  documentType: DocumentTypeKey
  hostType: DocumentHostTypeKey
  hostSlug: string
  documentSlug: string
  fileName: string
}

/**
 * Sanitize a user-supplied file name for use in an S3 object key.
 * Keeps alphanumerics, dots, hyphens, underscores; collapses other runs to `_`.
 */
export function sanitizeFileName(fileName: string): string {
  const base = fileName.trim().replace(/[/\\]+/g, '_')
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/_+/g, '_')
  const trimmed = cleaned.replace(/^_+|_+$/g, '')
  return trimmed.length > 0 ? trimmed.slice(0, 200) : 'file'
}

/**
 * S3 key layout: org/{orgSlug}/{documentType}/{hostType}/{hostSlug}/{documentSlug}__{sanitizedFileName}
 */
export function buildStorageKey(input: BuildStorageKeyInput): string {
  const file = sanitizeFileName(input.fileName)
  return [
    'org',
    input.orgSlug,
    input.documentType,
    input.hostType,
    input.hostSlug,
    `${input.documentSlug}__${file}`,
  ].join('/')
}

export type HeadObjectResult = {
  exists: boolean
  contentLength: number | null
  contentType: string | null
  versionId: string | null
  etag: string | null
}

export type ObjectVersionRef = {
  versionId: string
  isDeleteMarker: boolean
}

export type ListedObjectVersions = {
  versions: ObjectVersionRef[]
  /** True when S3 still had versions after 20 pages. The caller must not mark the row finished. */
  truncated: boolean
}

export type PresignedPost = {
  url: string
  fields: Record<string, string>
}

export type OpenObjectReadResult = {
  body: Readable
  contentLength: number | null
}

function toNodeReadable(body: unknown): Readable | null {
  if (body == null) return null
  if (body instanceof Readable) return body
  if (typeof (body as { getReader?: unknown }).getReader === 'function') {
    return Readable.fromWeb(body as WebReadableStream)
  }
  return null
}

function isS3NotFound(err: unknown): boolean {
  const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
  const name = (err as { name?: string }).name
  return status === 404 || name === 'NotFound' || name === 'NoSuchKey'
}

export class DocumentStorageService {
  constructor(
    private readonly s3: S3Client,
    private readonly bucketName: string = getDocumentsBucketName(),
    private readonly urlTtlSeconds: number = getDocumentsUrlTtlSeconds(),
  ) {}

  getExpiresInSeconds(): number {
    return this.urlTtlSeconds
  }

  /** Exact key, content type, and byte length. Never log the returned fields. */
  async presignPost(
    storageKey: string,
    contentType: string,
    byteSize: number,
  ): Promise<PresignedPost> {
    const signed = await createPresignedPost(this.s3, {
      Bucket: this.bucketName,
      Key: storageKey,
      Expires: this.urlTtlSeconds,
      Fields: { key: storageKey, 'Content-Type': contentType },
      Conditions: [
        ['eq', '$key', storageKey],
        ['eq', '$Content-Type', contentType],
        ['content-length-range', byteSize, byteSize],
      ],
    })
    return { url: signed.url, fields: signed.fields }
  }

  /**
   * Presigned GET URLs are bearer capability tokens for their TTL. AuthZ is
   * checked only at issuance time. Never log the returned URL.
   */
  async presignGet(
    storageKey: string,
    fileName: string,
    options?: {
      disposition?: 'attachment' | 'inline'
      contentType?: string
      versionId?: string | null
      expiresIn?: number
    },
  ): Promise<string> {
    const disposition = options?.disposition ?? 'attachment'
    const contentType = options?.contentType?.trim()
    const versionId = options?.versionId ?? undefined
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: storageKey,
      ResponseContentDisposition: contentDisposition(disposition, fileName),
      ...(versionId != null && versionId.length > 0 ? { VersionId: versionId } : {}),
      ...(contentType != null && contentType.length > 0
        ? { ResponseContentType: contentType }
        : {}),
    })
    const expiresIn = options?.expiresIn ?? this.urlTtlSeconds
    return getSignedUrl(this.s3, command, { expiresIn })
  }

  async headObject(storageKey: string, versionId?: string | null): Promise<HeadObjectResult> {
    try {
      const out = await this.s3.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: storageKey,
          ...(versionId != null && versionId.length > 0 ? { VersionId: versionId } : {}),
        }),
      )
      return {
        exists: true,
        contentLength: out.ContentLength ?? null,
        contentType: out.ContentType ?? null,
        versionId: out.VersionId ?? null,
        etag: out.ETag ?? null,
      }
    } catch (err: unknown) {
      if (isS3NotFound(err)) {
        return {
          exists: false,
          contentLength: null,
          contentType: null,
          versionId: null,
          etag: null,
        }
      }
      throw err
    }
  }

  /** First bytes of one object version. Used to check the file signature. */
  async getObjectPrefix(
    storageKey: string,
    versionId: string | null,
    length: number,
  ): Promise<Uint8Array | null> {
    try {
      const out = await this.s3.send(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: storageKey,
          Range: `bytes=0-${Math.max(0, length - 1)}`,
          ...(versionId != null && versionId.length > 0 ? { VersionId: versionId } : {}),
        }),
      )
      if (out.Body == null) return null
      return out.Body.transformToByteArray()
    } catch (err: unknown) {
      if (isS3NotFound(err)) return null
      throw err
    }
  }

  async listKeyVersions(storageKey: string): Promise<ListedObjectVersions> {
    const versions: ObjectVersionRef[] = []
    let keyMarker: string | undefined
    let versionIdMarker: string | undefined
    let truncated = false
    for (let page = 0; page < 20; page += 1) {
      const out = await this.s3.send(
        new ListObjectVersionsCommand({
          Bucket: this.bucketName,
          Prefix: storageKey,
          KeyMarker: keyMarker,
          VersionIdMarker: versionIdMarker,
        }),
      )
      for (const version of out.Versions ?? []) {
        if (version.Key === storageKey && version.VersionId != null) {
          versions.push({ versionId: version.VersionId, isDeleteMarker: false })
        }
      }
      for (const marker of out.DeleteMarkers ?? []) {
        if (marker.Key === storageKey && marker.VersionId != null) {
          versions.push({ versionId: marker.VersionId, isDeleteMarker: true })
        }
      }
      if (out.IsTruncated !== true) return { versions, truncated: false }
      truncated = true
      keyMarker = out.NextKeyMarker
      versionIdMarker = out.NextVersionIdMarker
    }
    return { versions, truncated }
  }

  async deleteKeyVersion(storageKey: string, versionId: string): Promise<void> {
    await this.s3.send(
      new DeleteObjectCommand({
        Bucket: this.bucketName,
        Key: storageKey,
        VersionId: versionId,
      }),
    )
  }

  /**
   * Server-side read for view/download. The caller pipes `body` and must destroy
   * it. Prefer this over sending a presigned GET URL to the browser — those URLs
   * are bearer tokens for their TTL.
   */
  async openObjectRead(
    storageKey: string,
    versionId?: string | null,
  ): Promise<OpenObjectReadResult | null> {
    try {
      const out = await this.s3.send(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: storageKey,
          ...(versionId != null && versionId.length > 0 ? { VersionId: versionId } : {}),
        }),
      )
      const body = toNodeReadable(out.Body)
      if (body == null) return null
      return { body, contentLength: out.ContentLength ?? null }
    } catch (err: unknown) {
      if (isS3NotFound(err)) return null
      throw err
    }
  }
}

export function createDocumentStorageService(s3: S3Client): DocumentStorageService {
  return new DocumentStorageService(s3)
}
