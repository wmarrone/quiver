import { expect, it, vi } from 'vitest'
import { applyIntegrationAuthEnv } from './integrationEnv'

it('restores prior integration auth env, including a variable that was unset', () => {
  const priorSecure = process.env.SESSION_COOKIE_SECURE
  const priorQuiver = process.env.QUIVER_ENV
  const priorBucket = process.env.DOCUMENTS_BUCKET_NAME
  try {
    process.env.SESSION_COOKIE_SECURE = 'true'
    process.env.QUIVER_ENV = 'prod'
    delete process.env.DOCUMENTS_BUCKET_NAME

    applyIntegrationAuthEnv()
    expect(process.env.SESSION_COOKIE_SECURE).toBe('false')
    expect(process.env.QUIVER_ENV).toBe('dev')
    expect(process.env.DOCUMENTS_BUCKET_NAME).toBe('quiver-integration-documents')

    vi.unstubAllEnvs()

    expect(process.env.SESSION_COOKIE_SECURE).toBe('true')
    expect(process.env.QUIVER_ENV).toBe('prod')
    expect(process.env.DOCUMENTS_BUCKET_NAME).toBeUndefined()
  } finally {
    if (priorSecure === undefined) delete process.env.SESSION_COOKIE_SECURE
    else process.env.SESSION_COOKIE_SECURE = priorSecure
    if (priorQuiver === undefined) delete process.env.QUIVER_ENV
    else process.env.QUIVER_ENV = priorQuiver
    if (priorBucket === undefined) delete process.env.DOCUMENTS_BUCKET_NAME
    else process.env.DOCUMENTS_BUCKET_NAME = priorBucket
  }
})
