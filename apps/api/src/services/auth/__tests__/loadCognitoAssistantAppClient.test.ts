import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SecretsLoader } from '../../secrets/SecretsLoader'
import { resolveAssistantClientId } from '../loadCognitoAssistantAppClient'

const ENV = 'unit'
const SECRET = `quiver/${ENV}/cognito-assistant-app-client`

function secretsReturning(value: unknown): SecretsLoader {
  return {
    getJson: vi.fn().mockResolvedValue(value),
  } as unknown as SecretsLoader
}

function secretsThrowing(): SecretsLoader {
  return {
    getJson: vi.fn().mockRejectedValue(new Error('missing')),
  } as unknown as SecretsLoader
}

describe('resolveAssistantClientId', () => {
  const previous = process.env.COGNITO_ASSISTANT_APP_CLIENT_ID

  afterEach(() => {
    if (previous == null) {
      delete process.env.COGNITO_ASSISTANT_APP_CLIENT_ID
    } else {
      process.env.COGNITO_ASSISTANT_APP_CLIENT_ID = previous
    }
  })

  it('uses the client id from the secret when it is present', async () => {
    process.env.COGNITO_ASSISTANT_APP_CLIENT_ID = 'from-env'
    const secrets = secretsReturning({ clientId: 'from-secret', clientSecret: 's' })
    await expect(resolveAssistantClientId(secrets, ENV)).resolves.toBe('from-secret')
    expect(secrets.getJson).toHaveBeenCalledWith(SECRET)
  })

  it('falls back to the env var when the secret has no id', async () => {
    process.env.COGNITO_ASSISTANT_APP_CLIENT_ID = 'from-env'
    const secrets = secretsReturning({})
    await expect(resolveAssistantClientId(secrets, ENV)).resolves.toBe('from-env')
  })

  it('falls back to the env var when the secret cannot be read', async () => {
    process.env.COGNITO_ASSISTANT_APP_CLIENT_ID = 'from-env'
    await expect(resolveAssistantClientId(secretsThrowing(), ENV)).resolves.toBe('from-env')
  })
})
