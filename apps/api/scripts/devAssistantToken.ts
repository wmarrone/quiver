/**
 * Mint an assistant access token for a locally running API.
 *
 * The dev server verifies Bearer tokens with CognitoAccessTokenVerifier.forUserPool
 * (the pool JWKS and the assistant app client id). Integration-test signatures are
 * not accepted. This script refreshes the Cognito refresh stored on the user's
 * assistant grant, using the same client id and secret the API loads from the
 * environment or Secrets Manager. It does not add a verifier bypass.
 *
 * Refuses to run unless NODE_ENV is development or test.
 *
 *   pnpm --filter @quiver/api dev:assistant-token -- --user ada@example.com
 *   pnpm --filter @quiver/api dev:assistant-token -- --user 42 --setup
 *
 * --scope defaults to "openid quiver/api.read". Any other value is refused.
 * Cognito still issues the scope stored on the grant, and a locally signed
 * token would fail the pool signature check. Verify writes with
 * `dev:assistant-local -- --write` until the pool has `api.write` and the
 * user reconnects with the consent box ticked.
 * --expired is refused. Cognito will not issue an already-expired access token.
 *
 *   TOKEN=$(pnpm --filter @quiver/api dev:assistant-token -- --user ada@example.com | awk '/^access_token=/{print substr($0,14)}')
 *   curl -s -X POST http://localhost:3000/mcp \
 *     -H "Authorization: Bearer $TOKEN" \
 *     -H "Content-Type: application/json" \
 *     -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
 */
import 'dotenv/config'
import 'reflect-metadata'
import { KMSClient } from '@aws-sdk/client-kms'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { decodeJwt } from 'jose'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import {
  getAppFieldsKmsKeyArn,
  getAwsRegion,
  getEnvName,
  readPlatformAssistantMcpOverride,
} from '../src/config/env'
import { AppDataSource } from '../src/db/data-source'
import { PlatformSetting } from '../src/entities/PlatformSetting'
import { User } from '../src/entities/User'
import { loadCognitoAssistantAppClientCredentials } from '../src/services/auth/loadCognitoAssistantAppClient'
import { refreshWithRefreshToken } from '../src/services/auth/tokenExchange'
import { createAssistantRuntime } from '../src/services/assistant/assistantRuntime'
import { EncryptedFieldService } from '../src/services/crypto/EncryptedFieldService'
import { PlatformSettingsService } from '../src/services/platformSettings/PlatformSettingsService'
import { SecretsLoader } from '../src/services/secrets/SecretsLoader'

const DEFAULT_SCOPE = 'openid quiver/api.read'

export type TokenArgs = {
  user: string
  scope: string
  setup: boolean
  expired: boolean
}

export function assertDevOnly(nodeEnv: string | undefined): void {
  if (nodeEnv === 'development' || nodeEnv === 'test') return
  const shown = nodeEnv == null || nodeEnv.length === 0 ? 'unset' : nodeEnv
  throw new Error(
    `Refusing to mint an assistant token because NODE_ENV is ${shown}. This script runs only when NODE_ENV is development or test.`,
  )
}

export function parseTokenArgs(argv: string[]): TokenArgs {
  let user: string | undefined
  let scope = DEFAULT_SCOPE
  let setup = false
  let expired = false
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? ''
    if (arg === '--') continue
    if (arg === '--setup') {
      setup = true
      continue
    }
    if (arg === '--expired') {
      expired = true
      continue
    }
    if (arg === '--user' || arg.startsWith('--user=')) {
      user = arg === '--user' ? argv[(i += 1)] : arg.slice('--user='.length)
      if (user == null || user.length === 0 || user.startsWith('--')) {
        throw new Error('--user requires an email or numeric id')
      }
      continue
    }
    if (arg === '--scope' || arg.startsWith('--scope=')) {
      scope = arg === '--scope' ? (argv[(i += 1)] ?? '') : arg.slice('--scope='.length)
      if (scope.length === 0 || scope.startsWith('--')) throw new Error('--scope requires a value')
      continue
    }
    throw new Error(`Unknown argument ${arg}`)
  }
  if (user == null) throw new Error('--user is required')
  return { user, scope, setup, expired }
}

async function enableAssistantFlag(): Promise<string[]> {
  const changes: string[] = []
  const repo = AppDataSource.getRepository(PlatformSetting)
  const existing = await repo.findOne({ where: { settingKey: 'platform.assistant_mcp' } })
  if (existing == null) {
    await repo.save(repo.create({ settingKey: 'platform.assistant_mcp', valueJson: true }))
    changes.push('created platform.assistant_mcp=true')
  } else if (existing.valueJson !== true) {
    changes.push(
      `updated platform.assistant_mcp from ${JSON.stringify(existing.valueJson)} to true`,
    )
    existing.valueJson = true
    await repo.save(existing)
  } else {
    changes.push('platform.assistant_mcp was already true')
  }
  const override = readPlatformAssistantMcpOverride()
  if (override === true) changes.push('PLATFORM_ASSISTANT_MCP=true overrides the database')
  if (override === false) {
    changes.push('PLATFORM_ASSISTANT_MCP=false overrides the database, so the API stays off')
  }
  return changes
}

async function main(): Promise<void> {
  assertDevOnly(process.env.NODE_ENV)
  const args = parseTokenArgs(process.argv.slice(2))
  if (args.expired) {
    throw new Error(
      'Refusing --expired. Cognito will not issue an already-expired access token, and this API verifies the pool signature.',
    )
  }
  if (args.scope !== DEFAULT_SCOPE) {
    throw new Error(
      `Refusing --scope ${JSON.stringify(args.scope)}. The assistant client issues only "${DEFAULT_SCOPE}". A token signed anywhere else fails the pool signature check before the scope check.`,
    )
  }

  const region = getAwsRegion()
  const secrets = new SecretsLoader(new SecretsManagerClient({ region }))
  const credentials = await loadCognitoAssistantAppClientCredentials(secrets, getEnvName())
  if (credentials == null || credentials.clientId.length === 0) {
    throw new Error(
      'The assistant Cognito client id is not configured. Set COGNITO_ASSISTANT_APP_CLIENT_ID, or make quiver/<env>/cognito-assistant-app-client readable.',
    )
  }

  if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  const encryptedFields = new EncryptedFieldService({
    kms: new KMSClient({ region }),
    keyArn: getAppFieldsKmsKeyArn(),
    env: getEnvName(),
  })
  const platformSettings = new PlatformSettingsService(AppDataSource)
  const runtime = createAssistantRuntime({
    dataSource: AppDataSource,
    encryptedFields,
    platformSettings,
    credentials,
  })

  const user = await findUser(args.user)

  if (args.setup) {
    const changes = await enableAssistantFlag()
    const grant = await runtime.grants.findForUser(user.id, credentials.clientId)
    if (grant == null) {
      changes.push(
        'no assistant grant existed. None was created: Cognito has not stored a refresh for this user. Connect the assistant once, then rerun.',
      )
    } else if (grant.status !== 'active') {
      changes.push(`assistant grant ${grant.slug} is ${grant.status} and was left unchanged`)
    } else if (grant.cognitoRefreshCiphertext == null) {
      changes.push(`assistant grant ${grant.slug} is active and has no stored Cognito refresh`)
    } else {
      changes.push(`assistant grant ${grant.slug} is active and has a stored Cognito refresh`)
    }
    for (const line of changes) console.log(`setup: ${line}`)
  }

  if (user.deactivatedAt != null) throw new Error('That user is deactivated.')
  if (user.cognitoSub == null || user.cognitoSub.length === 0) {
    throw new Error('That user has no cognitoSub, so an access token cannot be matched to them.')
  }
  if (user.org?.type === PLATFORM_ORG_TYPE_CODE) {
    throw new Error(
      'That user belongs to the platform org. The assistant authenticator refuses it.',
    )
  }
  if (credentials.clientSecret == null) {
    throw new Error(
      'The assistant Cognito client secret is not available. Set COGNITO_ASSISTANT_APP_CLIENT_SECRET, or sign in so Secrets Manager can load it. This script will not invent a token.',
    )
  }

  const grant = await runtime.grants.findForUser(user.id, credentials.clientId)
  if (grant == null || grant.status !== 'active') {
    throw new Error(
      'No active assistant grant for this user and assistant client. Re-run with --setup after connecting the assistant once.',
    )
  }
  const refresh = await runtime.grants.readCognitoRefresh(grant)
  if (refresh == null || refresh.length === 0) {
    throw new Error('The active grant has no Cognito refresh to exchange.')
  }
  const minted = await refreshWithRefreshToken(refresh, credentials, grant.cognitoUsername)
  if (minted.refreshToken !== refresh) {
    await runtime.grants.noteRotatedCognitoRefresh(grant, minted.refreshToken)
  }
  const claims = decodeJwt(minted.accessToken)
  const expiresAt =
    typeof claims.exp === 'number' ? new Date(claims.exp * 1000).toISOString() : 'unknown'
  console.log(`expires_at=${expiresAt}`)
  console.log(`access_token=${minted.accessToken}`)
}

async function findUser(userArg: string): Promise<User> {
  const repo = AppDataSource.getRepository(User)
  const numeric = /^[1-9][0-9]*$/.test(userArg)
  const user = numeric
    ? await repo.findOne({ where: { id: Number(userArg) }, relations: ['org'] })
    : await repo.findOne({ where: { email: userArg }, relations: ['org'] })
  if (user == null) throw new Error(`No user matched ${userArg}.`)
  return user
}

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? ''
  return entry.endsWith('devAssistantToken.ts') || entry.endsWith('devAssistantToken.js')
}

if (isDirectRun()) {
  void main()
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : 'Assistant token mint failed'
      console.error(message)
      process.exitCode = 1
    })
    .finally(async () => {
      if (AppDataSource.isInitialized) await AppDataSource.destroy()
    })
}
