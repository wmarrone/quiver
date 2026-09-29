import { GetSecretValueCommand, type SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { describe, expect, it, vi } from 'vitest'
import { SecretsLoader } from '../../services/secrets/SecretsLoader'
import {
  loadNoahEsClientMaterial,
  loadNoahEsPepper,
  NoahEsClientSecretInvalid,
} from '../../services/noahEs/NoahEsPlatformSecret'

function loader(secret: string) {
  const send = vi.fn().mockResolvedValue({ SecretString: secret })
  const client = { send } as unknown as SecretsManagerClient
  return { secrets: new SecretsLoader(client), send }
}

describe('NOAH ES SecretsLoader seam', () => {
  it('loads the client JSON and the pepper by secret name', async () => {
    const client = loader(
      JSON.stringify({ target: 'qa', clientId: 'cid', clientSecret: 'not-in-a-dto' }),
    )
    const material = await loadNoahEsClientMaterial(client.secrets, 'test', 'qa')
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
    const broken = loader('{"target":"qa","clientId":"only"}')
    await expect(loadNoahEsClientMaterial(broken.secrets, 'test', 'qa')).rejects.toThrow(
      /clientSecret/,
    )
  })

  it('refuses a client secret issued for another target or with no target', async () => {
    for (const body of [
      { target: 'us', clientId: 'cid', clientSecret: 'qa-secret-value' },
      { target: 'QA', clientId: 'cid', clientSecret: 'qa-secret-value' },
      { clientId: 'cid', clientSecret: 'qa-secret-value' },
    ]) {
      const client = loader(JSON.stringify(body))
      const failure = loadNoahEsClientMaterial(client.secrets, 'test', 'qa')
      await expect(failure).rejects.toBeInstanceOf(NoahEsClientSecretInvalid)
      await expect(failure).rejects.not.toThrow(/qa-secret-value|cid/)
    }
    const off = loader(JSON.stringify({ target: '', clientId: 'cid', clientSecret: 's' }))
    await expect(loadNoahEsClientMaterial(off.secrets, 'test', '')).rejects.toBeInstanceOf(
      NoahEsClientSecretInvalid,
    )
  })

  it('reports a missing or unreadable secret as a client secret problem', async () => {
    const send = vi.fn().mockRejectedValue(new Error('ResourceNotFoundException'))
    const missing = new SecretsLoader({ send } as unknown as SecretsManagerClient)
    await expect(loadNoahEsClientMaterial(missing, 'dev', 'qa')).rejects.toBeInstanceOf(
      NoahEsClientSecretInvalid,
    )
    for (const raw of ['not-json', 'null']) {
      await expect(
        loadNoahEsClientMaterial(loader(raw).secrets, 'dev', 'qa'),
      ).rejects.toBeInstanceOf(NoahEsClientSecretInvalid)
    }
  })
})
