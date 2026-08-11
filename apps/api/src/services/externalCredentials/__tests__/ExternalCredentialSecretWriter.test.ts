import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  deleteExternalCredentialSecret,
  getExternalCredentialSecret,
  putExternalCredentialSecret,
} from '../ExternalCredentialSecretWriter'

const KMS_ARN = 'arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b'

describe('ExternalCredentialSecretWriter', () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    process.env.SECRETS_MANAGER_KMS_KEY_ARN = KMS_ARN
  })

  function mockClient(sendImpl: ReturnType<typeof vi.fn>) {
    return { send: sendImpl } as never
  }

  function mockSecrets() {
    return {
      clearCache: vi.fn(),
      getSecretString: vi.fn(),
    }
  }

  it('CreateSecret carries KmsKeyId and documented secret name', async () => {
    const send = vi.fn().mockResolvedValue({
      ARN: 'arn:aws:secretsmanager:us-east-2:123:secret:test',
    })
    const secrets = mockSecrets()

    const out = await putExternalCredentialSecret(
      mockClient(send),
      secrets as never,
      'dev',
      'practiceorgslug1234567',
      'credslug123456789012345',
      { username: 'u', password: 'password12' },
    )

    expect(out.secretName).toBe(
      'quiver/dev/org/practiceorgslug1234567/external-credential/credslug123456789012345',
    )
    expect(send).toHaveBeenCalledTimes(1)
    const cmd = send.mock.calls[0]![0] as {
      input: { Name: string; KmsKeyId: string; SecretString: string }
    }
    expect(cmd.input.Name).toBe(out.secretName)
    expect(cmd.input.KmsKeyId).toBe(KMS_ARN)
    expect(JSON.parse(cmd.input.SecretString)).toEqual({ username: 'u', password: 'password12' })
    expect(secrets.clearCache).toHaveBeenCalled()
  })

  it('allowOverwrite false rethrows ResourceExistsException', async () => {
    const exists = Object.assign(new Error('exists'), { name: 'ResourceExistsException' })
    const send = vi.fn().mockRejectedValue(exists)
    const secrets = mockSecrets()

    await expect(
      putExternalCredentialSecret(
        mockClient(send),
        secrets as never,
        'dev',
        'practiceorgslug1234567',
        'credslug123456789012345',
        { username: null, password: 'password12' },
      ),
    ).rejects.toMatchObject({ name: 'ResourceExistsException' })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('allowOverwrite true falls through to PutSecretValue + DescribeSecret', async () => {
    const exists = Object.assign(new Error('exists'), { name: 'ResourceExistsException' })
    const send = vi
      .fn()
      .mockRejectedValueOnce(exists)
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        ARN: 'arn:aws:secretsmanager:us-east-2:123:secret:rotated',
      })
    const secrets = mockSecrets()

    const out = await putExternalCredentialSecret(
      mockClient(send),
      secrets as never,
      'dev',
      'practiceorgslug1234567',
      'credslug123456789012345',
      { username: 'u', password: 'rotatedpass1' },
      { allowOverwrite: true },
    )

    expect(out.secretArn).toBe('arn:aws:secretsmanager:us-east-2:123:secret:rotated')
    expect(send).toHaveBeenCalledTimes(3)
    expect(secrets.clearCache).toHaveBeenCalled()
  })

  it('getExternalCredentialSecret rejects missing/empty/non-string password', async () => {
    const secrets = mockSecrets()
    secrets.getSecretString = vi.fn().mockResolvedValue(JSON.stringify({ username: 'u' }))
    await expect(getExternalCredentialSecret(secrets as never, 'arn')).rejects.toThrow(
      /missing password/,
    )

    secrets.getSecretString = vi.fn().mockResolvedValue(JSON.stringify({ password: '' }))
    await expect(getExternalCredentialSecret(secrets as never, 'arn')).rejects.toThrow(
      /missing password/,
    )

    secrets.getSecretString = vi.fn().mockResolvedValue(JSON.stringify({ password: 123 }))
    await expect(getExternalCredentialSecret(secrets as never, 'arn')).rejects.toThrow(
      /missing password/,
    )
  })

  it('getExternalCredentialSecret coerces non-string username to null', async () => {
    const secrets = mockSecrets()
    secrets.getSecretString = vi
      .fn()
      .mockResolvedValue(JSON.stringify({ username: 42, password: 'password12' }))
    await expect(getExternalCredentialSecret(secrets as never, 'arn')).resolves.toEqual({
      username: null,
      password: 'password12',
    })
  })

  it('deleteExternalCredentialSecret force-deletes and clears cache', async () => {
    const send = vi.fn().mockResolvedValue({})
    const secrets = mockSecrets()

    await deleteExternalCredentialSecret(
      mockClient(send),
      secrets as never,
      'arn:aws:secretsmanager:us-east-2:123:secret:test',
    )

    const cmd = send.mock.calls[0]![0] as {
      input: { SecretId: string; ForceDeleteWithoutRecovery: boolean }
    }
    expect(cmd.input.SecretId).toBe('arn:aws:secretsmanager:us-east-2:123:secret:test')
    expect(cmd.input.ForceDeleteWithoutRecovery).toBe(true)
    expect(secrets.clearCache).toHaveBeenCalled()
  })
})
