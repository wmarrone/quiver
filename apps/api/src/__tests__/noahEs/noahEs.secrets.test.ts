import { GetSecretValueCommand, type SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { describe, expect, it, vi } from 'vitest'
import { SecretsLoader } from '../../services/secrets/SecretsLoader'
import {
  loadNoahEsClientMaterial,
  loadNoahEsPepper,
} from '../../services/noahEs/NoahEsPlatformSecret'

function loader(secret: string) {
  const send = vi.fn().mockResolvedValue({ SecretString: secret })
  const client = { send } as unknown as SecretsManagerClient
  return { secrets: new SecretsLoader(client), send }
}

describe('NOAH ES SecretsLoader seam', () => {
  it('loads the client JSON and the pepper by secret name', async () => {
    const client = loader(JSON.stringify({ clientId: 'cid', clientSecret: 'not-in-a-dto' }))
    const material = await loadNoahEsClientMaterial(client.secrets, 'test')
    expect(material.clientId).toBe('cid')
    expect(client.send).toHaveBeenCalledWith(expect.any(GetSecretValueCommand))
    const input = client.send.mock.calls[0]?.[0] as GetSecretValueCommand
    expect(input.input.SecretId).toBe('quiver/test/himsa-noah-es-client')
    const pepper = loader('pepper-value-must-be-at-least-32b')
    await expect(loadNoahEsPepper(pepper.secrets, 'test')).resolves.toBe(
      'pepper-value-must-be-at-least-32b',
    )
    const short = loader('too-short')
    await expect(loadNoahEsPepper(short.secrets, 'test')).rejects.toThrow(/too short/)
    const broken = loader('{"clientId":"only"}')
    await expect(loadNoahEsClientMaterial(broken.secrets, 'test')).rejects.toThrow(/clientSecret/)
  })
})
