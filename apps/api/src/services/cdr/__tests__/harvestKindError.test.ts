import { describe, expect, it } from 'vitest'
import { SunoClientError } from '../../../cdr/adapters/suno'
import { harvestKindErrorFromException } from '../harvestKindError'

describe('harvestKindErrorFromException', () => {
  it('includes request url and params from SunoError', () => {
    const err = new SunoClientError('Suno returned 404', 404, {
      url: 'https://prod.suno.tech/v1/staff/',
      params: { limit: '100' },
    })
    expect(harvestKindErrorFromException('ehr_user', err)).toEqual({
      kind: 'ehr_user',
      error: 'Suno returned 404',
      requestUrl: 'https://prod.suno.tech/v1/staff/',
      requestParams: { limit: '100' },
    })
  })

  it('omits request fields for non-Suno errors', () => {
    expect(harvestKindErrorFromException('clinic', new Error('db down'))).toEqual({
      kind: 'clinic',
      error: 'db down',
    })
  })
})
