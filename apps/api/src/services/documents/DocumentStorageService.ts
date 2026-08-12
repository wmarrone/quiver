import type { S3Client } from '@aws-sdk/client-s3'
import { HeadObjectCommand, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { DocumentHostTypeKey, DocumentTypeKey } from '@quiver/types'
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
}

export type GetObjectBytesResult = {
  bytes: Uint8Array
  contentType: string | null
  contentLength: number | null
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

  async presignPut(storageKey: string, contentType: string): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: storageKey,
      ContentType: contentType,
    })
    return getSignedUrl(this.s3, command, { expiresIn: this.urlTtlSeconds })
  }

  /**
   * Presigned GET URLs are bearer capability tokens for their TTL — never log the
   * full URL. AuthZ is checked only at issuance time.
   *
   * `attachment` forces a download; `inline` lets the browser display PDFs/images.
   */
  async presignGet(
    storageKey: string,
    fileName: string,
    options?: { disposition?: 'attachment' | 'inline'; contentType?: string },
  ): Promise<string> {
    const disposition = options?.disposition ?? 'attachment'
    const safeName = fileName.replace(/["\r\n]/g, '')
    const contentType = options?.contentType?.trim()
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: storageKey,
      ResponseContentDisposition: `${disposition}; filename="${safeName}"`,
      ...(contentType != null && contentType.length > 0
        ? { ResponseContentType: contentType }
        : {}),
    })
    return getSignedUrl(this.s3, command, { expiresIn: this.urlTtlSeconds })
  }

  async headObject(storageKey: string): Promise<HeadObjectResult> {
    try {
      const out = await this.s3.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: storageKey,
        }),
      )
      return {
        exists: true,
        contentLength: out.ContentLength ?? null,
        contentType: out.ContentType ?? null,
      }
    } catch (err: unknown) {
      if (isS3NotFound(err)) {
        return { exists: false, contentLength: null, contentType: null }
      }
      throw err
    }
  }

  /**
   * Server-side GET for view/download. Prefer this over sending a presigned GET
   * URL to the browser — those URLs are bearer tokens for their TTL.
   */
  async getObjectBytes(storageKey: string): Promise<GetObjectBytesResult | null> {
    try {
      const out = await this.s3.send(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: storageKey,
        }),
      )
      if (out.Body == null) {
        return null
      }
      const bytes = await out.Body.transformToByteArray()
      return {
        bytes,
        contentType: out.ContentType ?? null,
        contentLength: out.ContentLength ?? bytes.byteLength,
      }
    } catch (err: unknown) {
      if (isS3NotFound(err)) {
        return null
      }
      throw err
    }
  }
}

export function createDocumentStorageService(s3: S3Client): DocumentStorageService {
  return new DocumentStorageService(s3)
}
