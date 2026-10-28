import { DynamoDBClient, PutItemCommand } from '@aws-sdk/client-dynamodb'
import { S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import { presignPack } from './presign.js'

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn(async () => 'https://example.invalid/pack'),
}))

describe('presign (QVR-20-AC4, QVR-19-AC39)', () => {
  const dynamo = mockClient(DynamoDBClient)
  beforeEach(() => {
    dynamo.reset()
    vi.mocked(getSignedUrl).mockClear()
    dynamo.on(PutItemCommand).resolves({})
  })

  it('signs for 900 seconds and does not log the URL', async () => {
    const spy = vi.spyOn(log, 'logInfo')
    const url = await presignPack({
      s3: new S3Client({}),
      dynamo: new DynamoDBClient({}),
      auditTable: 'quiver-sanitize-audit',
      bucket: 'packs',
      runId: '20261028-abcd1234',
      operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
      purpose: 'QA walk of the audiology report',
      pepper: 'pepper-fixture-value',
    })
    expect(url).toContain('https://')
    expect(vi.mocked(getSignedUrl).mock.calls[0]?.[2]).toMatchObject({ expiresIn: 900 })
    expect(JSON.stringify(spy.mock.calls).includes(url)).toBe(false)
    expect(dynamo.commandCalls(PutItemCommand)).toHaveLength(1)
  })

  it('checks the purpose before signing', async () => {
    await expect(
      presignPack({
        s3: new S3Client({}),
        dynamo: new DynamoDBClient({}),
        auditTable: 'quiver-sanitize-audit',
        bucket: 'packs',
        runId: '20261028-abcd1234',
        operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
        purpose: 'see a@b.example',
        pepper: 'pepper-fixture-value',
      }),
    ).rejects.toThrow(/email/)
    expect(vi.mocked(getSignedUrl)).not.toHaveBeenCalled()
  })
})
