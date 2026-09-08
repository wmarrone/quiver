import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import type { S3Client } from '@aws-sdk/client-s3'
import { SUNO_ARCHIVE_PREFIX, SUNO_INBOUND_PREFIX, SUNO_SPLIT_PREFIX } from '@quiver/types'
import { assertNotInboundPut } from '../refuseInboundPut'
import { createSunoSplitS3Store } from '../sunoSplitS3'

describe('assertNotInboundPut', () => {
  it('refuses inbound keys and allows split and archive keys', () => {
    expect(() => assertNotInboundPut(`${SUNO_INBOUND_PREFIX}patient_report_09_04_2026_04_02_39.csv`)).toThrow(
      'refuse Put to inbound',
    )
    expect(() =>
      assertNotInboundPut(`${SUNO_SPLIT_PREFIX}1/patient/x.csv`),
    ).not.toThrow()
    expect(() =>
      assertNotInboundPut(`${SUNO_ARCHIVE_PREFIX}uploads/patient/x.csv/v1`),
    ).not.toThrow()
  })
})

describe('createSunoSplitS3Store inbound put', () => {
  it('refuses inbound Put without sending PutObject', async () => {
    const send = vi.fn()
    const store = createSunoSplitS3Store({
      s3: { send } as unknown as S3Client,
      bucket: 'relay',
    })
    await expect(
      store.putObject(
        `${SUNO_INBOUND_PREFIX}patient_report_09_04_2026_04_02_39.csv`,
        Readable.from('x'),
        1,
      ),
    ).rejects.toThrow('refuse Put to inbound')
    expect(send).not.toHaveBeenCalled()
  })
})
