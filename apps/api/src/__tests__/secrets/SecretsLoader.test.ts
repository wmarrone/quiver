import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager'
import { mockClient } from 'aws-sdk-client-mock'
import { SecretsLoader } from '../../services/secrets/SecretsLoader'

const sm = mockClient(SecretsManagerClient)
let loader: SecretsLoader
let callCount: number

beforeEach(() => {
  sm.reset()
  callCount = 0
  sm.on(GetSecretValueCommand).callsFake(() => {
    callCount += 1
    return { SecretString: `{"k":${callCount}}` }
  })
  loader = new SecretsLoader(new SecretsManagerClient({ region: 'us-east-2' }), {
    defaultTtlMs: 5 * 60 * 1000,
    maxEntries: 50,
  })
})

afterEach(() => {
  vi.useRealTimers()
  loader.clearCache()
})

describe('SecretsLoader', () => {
  it('caches by secret id until TTL, then refetches', async () => {
    vi.useFakeTimers()
    const a = 'quiver/dev/test-secret-a'
    const j1 = await loader.getJson<Record<string, number>>(a)
    expect(j1.k).toBe(1)
    const j2 = await loader.getJson<Record<string, number>>(a)
    expect(j2.k).toBe(1)
    expect(callCount).toBe(1)
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 1)
    const j3 = await loader.getJson<Record<string, number>>(a)
    expect(j3.k).toBe(2)
    expect(callCount).toBe(2)
  })

  it('forceRefresh always hits the SDK', async () => {
    const id = 'quiver/dev/x'
    await loader.getJson(id)
    await loader.getJson(id, { forceRefresh: true })
    expect(callCount).toBe(2)
  })

  it('naming helpers cover only system-wide secrets', () => {
    expect(SecretsLoader.secretNameDbCredentials('prod')).toBe('quiver/prod/db-credentials')
    expect(SecretsLoader.secretNameSessionSecret('prod')).toBe('quiver/prod/session-secret')
    expect(SecretsLoader.secretNameCognitoAppClient('prod')).toBe('quiver/prod/cognito-app-client')
    expect(SecretsLoader.secretNameHimsaNoahEsClient('prod')).toBe(
      'quiver/prod/himsa-noah-es-client',
    )
    expect(SecretsLoader.secretNameCognitoAssistantAppClient('prod')).toBe(
      'quiver/prod/cognito-assistant-app-client',
    )
  })

  it('has no naming helpers for org-scoped secrets', () => {
    // Org-scoped values live in encrypted columns (ADR-0005). A helper here
    // would be the first step back toward per-org Secrets Manager entries.
    // The platform HIMSA client and the assistant Cognito client are system-wide.
    const statics = Object.getOwnPropertyNames(SecretsLoader).filter((n) =>
      n.startsWith('secretName'),
    )
    expect(statics.sort()).toEqual([
      'secretNameCognitoAppClient',
      'secretNameCognitoAssistantAppClient',
      'secretNameDbCredentials',
      'secretNameHimsaNoahEsClient',
      'secretNameSessionSecret',
    ])
  })
})
