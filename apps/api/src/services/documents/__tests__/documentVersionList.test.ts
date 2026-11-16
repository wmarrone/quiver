import { ListObjectVersionsCommand, S3Client } from '@aws-sdk/client-s3'
import { mockClient } from 'aws-sdk-client-mock'
import { describe, expect, it } from 'vitest'
import { DocumentStorageService } from '../DocumentStorageService'

describe('document version listing', () => {
  it('reports truncation after 20 pages so the reaper does not finish the row', async () => {
    const s3 = mockClient(S3Client)
    s3.on(ListObjectVersionsCommand).resolves({
      IsTruncated: true,
      NextKeyMarker: 'k',
      NextVersionIdMarker: 'v',
      Versions: [{ Key: 'k', VersionId: 'v' }],
    })
    const storage = new DocumentStorageService(new S3Client({ region: 'us-east-2' }), 'bucket', 60)
    const listed = await storage.listKeyVersions('k')
    expect(listed.truncated).toBe(true)
    expect(s3.commandCalls(ListObjectVersionsCommand)).toHaveLength(20)
  })
})
