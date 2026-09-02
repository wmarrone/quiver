import {
  CreateSecretCommand,
  DescribeSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager'
import { DecryptCommand, EncryptCommand, KMSClient } from '@aws-sdk/client-kms'
import {
  CognitoIdentityProviderClient,
  CreateIdentityProviderCommand,
  DeleteIdentityProviderCommand,
  DescribeUserPoolClientCommand,
  ListIdentityProvidersCommand,
  UpdateUserPoolClientCommand,
} from '@aws-sdk/client-cognito-identity-provider'
import { mockClient } from 'aws-sdk-client-mock'
import type { Express } from 'express'
import {
  exportJWK,
  generateKeyPair,
  importJWK,
  type JWK,
  type JSONWebKeySet,
  type KeyLike,
} from 'jose'
import type { DataSource } from 'typeorm'
import { createApp } from '../../../apps/api/src/app'
import {
  buildCognitoIssuerIdToken,
  CognitoIdTokenVerifier,
} from '../../../apps/api/src/services/cognito/tokenVerifier'
import { createCognitoProvisioningService } from '../../../apps/api/src/services/cognito/CognitoProvisioningService'
import { EncryptedFieldService } from '../../../apps/api/src/services/crypto/EncryptedFieldService'
import { SecretsLoader } from '../../../apps/api/src/services/secrets/SecretsLoader'
import { applyIntegrationAuthEnv } from './integrationEnv'

const secretsMock = mockClient(SecretsManagerClient)
const cognitoMock = mockClient(CognitoIdentityProviderClient)
const kmsMock = mockClient(KMSClient)

export type IntegrationAppResult = {
  app: Express
  secretsMock: typeof secretsMock
  cognitoMock: typeof cognitoMock
  jwks: JSONWebKeySet
  idTokenSigningKey: KeyLike
  idTokenVerifier: CognitoIdTokenVerifier
}

function wireDefaultSecretsMocks(): void {
  secretsMock.on(GetSecretValueCommand).callsFake((input) => {
    const id = input.SecretId ?? ''
    if (id.includes('cognito-app-client')) {
      return {
        SecretString: JSON.stringify({
          clientId: process.env.COGNITO_APP_CLIENT_ID,
          client_secret: null,
        }),
      }
    }
    if (id.includes('auth-domain')) {
      return { SecretString: 'integration-oidc-client-secret-value' }
    }
    return { SecretString: '{}' }
  })
  secretsMock.on(CreateSecretCommand).resolves({
    ARN: 'arn:aws:secretsmanager:us-east-2:111122223333:secret:integration-test',
  })
  secretsMock.on(PutSecretValueCommand).resolves({})
  secretsMock.on(DescribeSecretCommand).resolves({
    ARN: 'arn:aws:secretsmanager:us-east-2:111122223333:secret:integration-test',
  })
}

function cognitoCommandInput<T extends object>(input: T | { input?: T }): T {
  return (input as { input?: T }).input ?? (input as T)
}

function wireDefaultCognitoMocks(): void {
  cognitoMock.on(ListIdentityProvidersCommand).resolves({ Providers: [] })
  cognitoMock.on(CreateIdentityProviderCommand).callsFake((input) => {
    const payload = cognitoCommandInput<{ ProviderName?: string }>(input)
    return {
      IdentityProvider: {
        ProviderName: payload.ProviderName ?? 'idp-integration',
      },
    }
  })
  cognitoMock.on(DeleteIdentityProviderCommand).resolves({})
  cognitoMock.on(DescribeUserPoolClientCommand).resolves({
    UserPoolClient: {
      SupportedIdentityProviders: ['COGNITO'],
      AllowedOAuthFlowsUserPoolClient: true,
      AllowedOAuthFlows: ['code'],
      AllowedOAuthScopes: ['openid', 'email', 'profile'],
    },
  })
  cognitoMock.on(UpdateUserPoolClientCommand).resolves({})
}

/**
 * Full Express app wiring against the given `DataSource`, with remote JWKS disabled and
 * AWS SDK clients mocked via `aws-sdk-client-mock`.
 */
export async function createIntegrationApp(dataSource: DataSource): Promise<IntegrationAppResult> {
  applyIntegrationAuthEnv()
  secretsMock.reset()
  cognitoMock.reset()
  kmsMock.reset()
  wireDefaultSecretsMocks()
  wireDefaultCognitoMocks()
  kmsMock.on(EncryptCommand).callsFake((input) => {
    const payload = (input as { input?: { Plaintext?: Uint8Array } }).input ?? input
    const plain = (payload as { Plaintext?: Uint8Array }).Plaintext
    return { CiphertextBlob: Buffer.from(plain ?? 'integration-kms') }
  })
  kmsMock.on(DecryptCommand).callsFake((input) => {
    const payload = (input as { input?: { CiphertextBlob?: Uint8Array } }).input ?? input
    const blob = (payload as { CiphertextBlob?: Uint8Array }).CiphertextBlob
    return { Plaintext: blob ?? Buffer.from('integration-kms') }
  })

  const region = process.env.AWS_REGION ?? 'us-east-2'
  const pool = process.env.COGNITO_USER_POOL_ID!
  // Single app client today: same id is used as the JWT `aud` (idTokenVerifier) and as the
  // Managed Login app client (CognitoProvisioningService.attachIdpToAppClient). If a second
  // app client is ever introduced, split this into two separate env vars.
  const clientId = process.env.COGNITO_APP_CLIENT_ID!
  const issuer = buildCognitoIssuerIdToken(region, pool)

  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true })
  const pubJwk = (await exportJWK(publicKey)) as JWK
  pubJwk.kid = 'int-k1'
  const privJwk = await exportJWK(privateKey)
  const idTokenSigningKey = (await importJWK({
    ...privJwk,
    ...pubJwk,
    kid: pubJwk.kid!,
  } as JWK)) as KeyLike

  const jwks: JSONWebKeySet = { keys: [pubJwk] }
  const idTokenVerifier = CognitoIdTokenVerifier.forTestJwks({
    issuer,
    audience: clientId,
    jwks,
  })

  const secretsManagerClient = new SecretsManagerClient({ region })
  const secrets = new SecretsLoader(secretsManagerClient)
  const integrationKms = {
    send: async (cmd: EncryptCommand | DecryptCommand) => {
      if (cmd instanceof EncryptCommand) {
        const plain = cmd.input.Plaintext
        return { CiphertextBlob: Buffer.from(plain ?? 'integration-kms') }
      }
      const blob = (cmd as DecryptCommand).input.CiphertextBlob
      return { Plaintext: blob ?? Buffer.from('integration-kms') }
    },
  } as unknown as KMSClient
  const encryptedFields = new EncryptedFieldService({
    kms: integrationKms,
    keyArn: process.env.APP_FIELDS_KMS_KEY_ARN!,
    env: process.env.QUIVER_ENV ?? 'dev',
  })
  const cognitoSdk = new CognitoIdentityProviderClient({ region })
  // Factory is (region, pool, appClientId, sdkClient?). Passing SecretsLoader as the
  // 4th arg made provision/reconcile call `.send` on the secrets loader (502/500).
  const cognitoProvisioning = createCognitoProvisioningService(region, pool, clientId, cognitoSdk)

  const { app } = await createApp({
    dataSource,
    secrets,
    secretsManagerClient,
    encryptedFields,
    cognitoTestOverrides: {
      idTokenVerifier,
      cognitoProvisioning,
    },
  })

  return { app, secretsMock, cognitoMock, jwks, idTokenSigningKey, idTokenVerifier }
}
