import { Upload } from '@aws-sdk/lib-storage'
import { Readable } from 'node:stream'
import { S3Client } from '@aws-sdk/client-s3'
import { describe, expect, it, vi } from 'vitest'
import { uploadStream } from './uploadStream.js'

vi.mock('@aws-sdk/lib-storage', () => {
  class FakeUpload {
    static last: { params?: Record<string, unknown>; tags?: unknown } | undefined
    constructor(opts: { params?: Record<string, unknown>; tags?: unknown }) {
      FakeUpload.last = opts
    }
    done(): Promise<void> {
      return Promise.resolve()
    }
    abort(): Promise<void> {
      return Promise.resolve()
    }
  }
  return { Upload: FakeUpload }
})

describe('uploadStream', () => {
  it('uploads the stream with SSE-KMS and the caller-supplied key id', async () => {
    await uploadStream(
      new S3Client({}),
      'packs',
      'packs/run.sql.gz',
      Readable.from(['x']),
      'alias/central',
    )
    const last = (Upload as unknown as { last?: { params?: Record<string, unknown> } }).last
    expect(last?.params?.ServerSideEncryption).toBe('aws:kms')
    expect(last?.params?.SSEKMSKeyId).toBe('alias/central')
    expect(last?.params?.Key).toBe('packs/run.sql.gz')
  })

  it('puts the tags on the upload', async () => {
    await uploadStream(
      new S3Client({}),
      'packs',
      'packs/run.sql.gz',
      Readable.from(['x']),
      'alias/central',
      [{ Key: 'run-id', Value: '20261028-abcd1234' }],
    )
    const last = (Upload as unknown as { last?: { tags?: unknown } }).last
    expect(last?.tags).toEqual([{ Key: 'run-id', Value: '20261028-abcd1234' }])
  })
})
