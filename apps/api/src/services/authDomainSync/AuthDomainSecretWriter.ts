import {
  CreateSecretCommand,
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
 * Creates or overwrites the OIDC client secret for an auth domain at the documented
 * Secrets Manager name. Clears the in-process cache for that id.
 */
export async function putAuthDomainOidcClientSecret(
  client: SecretsManagerClient,
  secrets: SecretsLoader,
  env: string,
  authDomainSlug: string,
  clientSecret: string,
): Promise<{ secretArn: string; secretName: string }> {
  const secretName = SecretsLoader.secretNameAuthDomainClientSecret(env, authDomainSlug)
  try {
    const out = await client.send(
      new CreateSecretCommand({
        Name: secretName,
        SecretString: clientSecret,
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
        new PutSecretValueCommand({ SecretId: secretName, SecretString: clientSecret }),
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
