import {
  CreateSecretCommand,
  DeleteSecretCommand,
  DescribeSecretCommand,
  type SecretsManagerClient,
  PutSecretValueCommand,
} from '@aws-sdk/client-secrets-manager'
import { SecretsLoader } from '../secrets/SecretsLoader'

function isResourceExistsException(e: unknown): boolean {
  return (
    e != null &&
    typeof e === 'object' &&
    (e as { name?: string }).name === 'ResourceExistsException'
  )
}

/**
 * Creates or overwrites the per-org EHR bearer token at the documented Secrets Manager name.
 */
export async function putOrgEhrBearerToken(
  client: SecretsManagerClient,
  secrets: SecretsLoader,
  env: string,
  orgSlug: string,
  ehrKey: string,
  bearerToken: string,
): Promise<{ secretArn: string; secretName: string }> {
  const secretName = SecretsLoader.secretNameOrgEhrBearerToken(env, orgSlug, ehrKey)
  try {
    const out = await client.send(
      new CreateSecretCommand({
        Name: secretName,
        SecretString: bearerToken,
      }),
    )
    if (out.ARN == null) {
      throw new Error('CreateSecret did not return ARN')
    }
    secrets.clearCache()
    return { secretArn: out.ARN, secretName }
  } catch (e) {
    if (isResourceExistsException(e)) {
      await client.send(
        new PutSecretValueCommand({ SecretId: secretName, SecretString: bearerToken }),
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

export async function getOrgEhrBearerToken(
  secrets: SecretsLoader,
  secretArn: string,
  options?: { forceRefresh?: boolean },
): Promise<string> {
  return secrets.getSecretString(secretArn, options)
}

export async function deleteOrgEhrBearerToken(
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
