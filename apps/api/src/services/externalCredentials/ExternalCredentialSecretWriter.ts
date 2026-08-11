import {
  CreateSecretCommand,
  DeleteSecretCommand,
  DescribeSecretCommand,
  type SecretsManagerClient,
  PutSecretValueCommand,
} from '@aws-sdk/client-secrets-manager'
import { getSecretsManagerKmsKeyArn } from '../../config/env'
import { SecretsLoader } from '../secrets/SecretsLoader'

export type ExternalCredentialSecretPayload = {
  username: string | null
  password: string
}

export type PutExternalCredentialSecretOptions = {
  /**
   * When true, overwrite an existing secret (rotate / username sync).
   * When false (default), ResourceExistsException propagates so create cannot
   * clobber another credential's password on a slug collision.
   */
  allowOverwrite?: boolean
}

function isResourceExistsException(e: unknown): boolean {
  return (
    e != null &&
    typeof e === 'object' &&
    (e as { name?: string }).name === 'ResourceExistsException'
  )
}

function serializePayload(payload: ExternalCredentialSecretPayload): string {
  return JSON.stringify({
    username: payload.username,
    password: payload.password,
  })
}

/**
 * Creates or (when allowOverwrite) overwrites the external credential secret
 * at the documented Secrets Manager name. Always encrypts with the central CMK.
 */
export async function putExternalCredentialSecret(
  client: SecretsManagerClient,
  secrets: SecretsLoader,
  env: string,
  orgSlug: string,
  credentialSlug: string,
  payload: ExternalCredentialSecretPayload,
  options?: PutExternalCredentialSecretOptions,
): Promise<{ secretArn: string; secretName: string }> {
  const allowOverwrite = options?.allowOverwrite === true
  const secretName = SecretsLoader.secretNameOrgExternalCredential(env, orgSlug, credentialSlug)
  const secretString = serializePayload(payload)
  const kmsKeyId = getSecretsManagerKmsKeyArn()
  try {
    const out = await client.send(
      new CreateSecretCommand({
        Name: secretName,
        SecretString: secretString,
        KmsKeyId: kmsKeyId,
      }),
    )
    if (out.ARN == null) {
      throw new Error('CreateSecret did not return ARN')
    }
    secrets.clearCache()
    return { secretArn: out.ARN, secretName }
  } catch (e) {
    if (isResourceExistsException(e) && allowOverwrite) {
      await client.send(
        new PutSecretValueCommand({ SecretId: secretName, SecretString: secretString }),
      )
    } else {
      throw e
    }
  }
  const d = await client.send(new DescribeSecretCommand({ SecretId: secretName }))
  if (d.ARN == null) {
    throw new Error('DescribeSecret did not return ARN')
  }
  secrets.clearCache()
  return { secretArn: d.ARN, secretName }
}

export async function getExternalCredentialSecret(
  secrets: SecretsLoader,
  secretArn: string,
  options?: { forceRefresh?: boolean },
): Promise<ExternalCredentialSecretPayload> {
  const raw = await secrets.getSecretString(secretArn, options)
  const parsed = JSON.parse(raw) as { username?: unknown; password?: unknown }
  if (typeof parsed.password !== 'string' || parsed.password.length === 0) {
    throw new Error('External credential secret is missing password')
  }
  const username =
    parsed.username == null
      ? null
      : typeof parsed.username === 'string'
        ? parsed.username
        : null
  return { username, password: parsed.password }
}

export async function deleteExternalCredentialSecret(
  client: SecretsManagerClient,
  secrets: SecretsLoader,
  secretArn: string,
): Promise<void> {
  await client.send(
    new DeleteSecretCommand({
      SecretId: secretArn,
      ForceDeleteWithoutRecovery: true,
    }),
  )
  secrets.clearCache()
}
