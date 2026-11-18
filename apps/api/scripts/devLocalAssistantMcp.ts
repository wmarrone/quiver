/**
 * Local MCP process that verifies assistant access tokens with a throwaway key.
 *
 * The server on port 3000 keeps Cognito. This process listens on port 3010,
 * writes an active assistant grant for the chosen user, and prints a token
 * that only this process will accept. The grant stores no Cognito refresh.
 * It refuses to run unless NODE_ENV is development or test.
 *
 *   pnpm --filter @quiver/api dev:assistant-local
 *   pnpm --filter @quiver/api dev:assistant-local -- --user mcp.tester@dev.arwaud.com --port 3010
 *   pnpm --filter @quiver/api dev:assistant-local -- --user mcp.tester@dev.arwaud.com --write
 *
 *   curl -s -X POST http://localhost:3010/mcp \
 *     -H "Authorization: Bearer $TOKEN" \
 *     -H "Content-Type: application/json" \
 *     -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
 */
import 'dotenv/config'
import 'reflect-metadata'
import { randomBytes } from 'node:crypto'
import type { Server } from 'node:http'
import { KMSClient } from '@aws-sdk/client-kms'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { generateSlug, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import {
  exportJWK,
  generateKeyPair,
  importJWK,
  SignJWT,
  type JWK,
  type JSONWebKeySet,
  type KeyLike,
} from 'jose'
import { createApp } from '../src/app'
import {
  getAppFieldsKmsKeyArn,
  getAwsRegion,
  getCognitoAppClientId,
  getCognitoUserPoolId,
  getEnvName,
} from '../src/config/env'
import { AppDataSource } from '../src/db/data-source'
import { AssistantOauthGrant } from '../src/entities/AssistantOauthGrant'
import { PlatformSetting } from '../src/entities/PlatformSetting'
import { User } from '../src/entities/User'
import { CognitoAccessTokenVerifier } from '../src/services/cognito/CognitoAccessTokenVerifier'
import { createCognitoProvisioningService } from '../src/services/cognito/CognitoProvisioningService'
import { CognitoIdTokenVerifier } from '../src/services/cognito/tokenVerifier'
import { EncryptedFieldService } from '../src/services/crypto/EncryptedFieldService'
import { SecretsLoader } from '../src/services/secrets/SecretsLoader'

const LOCAL_ASSISTANT_CLIENT_ID = 'local-dev-assistant'
const LOCAL_ISSUER = 'https://local.invalid/assistant'
const DEFAULT_USER = 'mcp.tester@dev.arwaud.com'
const DEFAULT_PORT = 3010

type LocalArgs = { user: string; port: number; write: boolean }

const READ_SCOPE = 'openid quiver/api.read'
const WRITE_SCOPE = 'openid quiver/api.read quiver/api.write'

function assertDevOnly(nodeEnv: string | undefined): void {
  if (nodeEnv === 'development' || nodeEnv === 'test') return
  const shown = nodeEnv == null || nodeEnv.length === 0 ? 'unset' : nodeEnv
  throw new Error(
    `Refusing to start the local assistant MCP because NODE_ENV is ${shown}. This script runs only when NODE_ENV is development or test.`,
  )
}

function parseArgs(argv: string[]): LocalArgs {
  let user = DEFAULT_USER
  let port = DEFAULT_PORT
  let write = false
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? ''
    if (arg === '--') continue
    if (arg === '--write') {
      write = true
      continue
    }
    if (arg === '--user' || arg.startsWith('--user=')) {
      user = arg === '--user' ? (argv[(i += 1)] ?? '') : arg.slice('--user='.length)
      if (user.length === 0 || user.startsWith('--'))
        throw new Error('--user requires an email or numeric id')
      continue
    }
    if (arg === '--port' || arg.startsWith('--port=')) {
      const raw = arg === '--port' ? (argv[(i += 1)] ?? '') : arg.slice('--port='.length)
      port = Number(raw)
      if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new Error('--port must be 1-65535')
      continue
    }
    throw new Error(`Unknown argument ${arg}`)
  }
  return { user, port, write }
}

async function findUser(userArg: string): Promise<User> {
  const repo = AppDataSource.getRepository(User)
  const numeric = /^[1-9][0-9]*$/.test(userArg)
  const user = numeric
    ? await repo.findOne({ where: { id: Number(userArg) }, relations: ['org'] })
    : await repo.findOne({ where: { email: userArg }, relations: ['org'] })
  if (user == null) throw new Error(`No user matched ${userArg}.`)
  if (user.cognitoSub == null || user.cognitoSub.length === 0) {
    throw new Error(`${user.email} has no cognito_sub, so the bearer lookup cannot find them.`)
  }
  if (user.deactivatedAt != null) throw new Error(`${user.email} is deactivated.`)
  if (user.org?.type === PLATFORM_ORG_TYPE_CODE) {
    throw new Error(`${user.email} is a platform-org user. The assistant refuses that home org.`)
  }
  return user
}

async function signingKey(): Promise<{ key: KeyLike; jwks: JSONWebKeySet }> {
  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true })
  const pubJwk = (await exportJWK(publicKey)) as JWK
  pubJwk.kid = 'local-dev-1'
  const privJwk = await exportJWK(privateKey)
  const key = (await importJWK({ ...privJwk, ...pubJwk, kid: pubJwk.kid } as JWK)) as KeyLike
  return { key, jwks: { keys: [pubJwk] } }
}

async function signAccess(
  key: KeyLike,
  sub: string,
  originJti: string,
  username: string,
  write: boolean,
): Promise<string> {
  return new SignJWT({
    token_use: 'access',
    client_id: LOCAL_ASSISTANT_CLIENT_ID,
    scope: write ? WRITE_SCOPE : READ_SCOPE,
    username,
    origin_jti: originJti,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'local-dev-1' })
    .setSubject(sub)
    .setIssuer(LOCAL_ISSUER)
    .setIssuedAt()
    .setExpirationTime('8h')
    .sign(key)
}

async function ensureWriteSetting(on: boolean): Promise<void> {
  const repo = AppDataSource.getRepository(PlatformSetting)
  const existing = await repo.findOne({ where: { settingKey: 'platform.assistant_mcp_write' } })
  if (existing == null) {
    await repo.save(repo.create({ settingKey: 'platform.assistant_mcp_write', valueJson: on }))
    return
  }
  existing.valueJson = on
  await repo.save(existing)
}

async function ensureGrant(
  user: User,
  originJti: string,
  write: boolean,
): Promise<AssistantOauthGrant> {
  const repo = AppDataSource.getRepository(AssistantOauthGrant)
  const existing = await repo.findOne({
    where: { userId: user.id, oauthClientId: LOCAL_ASSISTANT_CLIENT_ID },
  })
  const now = new Date()
  if (existing == null) {
    return repo.save(
      repo.create({
        slug: generateSlug(),
        userId: user.id,
        oauthClientId: LOCAL_ASSISTANT_CLIENT_ID,
        cognitoUsername: user.email,
        status: 'active',
        scopeLevel: write ? 'read_write' : 'read',
        generation: 1,
        cognitoOriginJti: originJti,
        cognitoRefreshCiphertext: null,
        connectedAt: now,
        revokedAt: null,
      }),
    )
  }
  existing.status = 'active'
  existing.scopeLevel = write ? 'read_write' : 'read'
  existing.generation += 1
  existing.cognitoOriginJti = originJti
  existing.cognitoUsername = user.email
  existing.cognitoRefreshCiphertext = null
  existing.connectedAt = now
  existing.revokedAt = null
  return repo.save(existing)
}

async function main(): Promise<void> {
  assertDevOnly(process.env.NODE_ENV)
  const args = parseArgs(process.argv.slice(2))
  const region = getAwsRegion()
  const secretsManagerClient = new SecretsManagerClient({ region })
  const secrets = new SecretsLoader(secretsManagerClient)
  const encryptedFields = new EncryptedFieldService({
    kms: new KMSClient({ region }),
    keyArn: getAppFieldsKmsKeyArn(),
    env: getEnvName(),
  })
  if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  const user = await findUser(args.user)
  const { key, jwks } = await signingKey()
  const credentials = { clientId: LOCAL_ASSISTANT_CLIENT_ID, clientSecret: 'local-dev-unused' }
  const originJti = randomBytes(16).toString('hex')
  if (args.write) await ensureWriteSetting(true)
  const grant = await ensureGrant(user, originJti, args.write)
  const accessVerifier = CognitoAccessTokenVerifier.forTestJwks({
    issuer: LOCAL_ISSUER,
    assistantClientId: LOCAL_ASSISTANT_CLIENT_ID,
    jwks,
  })
  const idVerifier = CognitoIdTokenVerifier.forTestJwks({
    issuer: LOCAL_ISSUER,
    audience: getCognitoAppClientId(),
    jwks,
  })
  const { app } = await createApp({
    dataSource: AppDataSource,
    secrets,
    secretsManagerClient,
    encryptedFields,
    cognitoTestOverrides: {
      idTokenVerifier: idVerifier,
      cognitoProvisioning: createCognitoProvisioningService(
        region,
        getCognitoUserPoolId(),
        getCognitoAppClientId(),
      ),
      accessVerifier,
      assistantIdVerifier: CognitoIdTokenVerifier.forTestJwks({
        issuer: LOCAL_ISSUER,
        audience: LOCAL_ASSISTANT_CLIENT_ID,
        jwks,
      }),
      assistantCredentials: credentials,
    },
  })
  const sub = user.cognitoSub
  if (sub == null || sub.length === 0) {
    throw new Error(`${user.email} has no cognito_sub, so the bearer lookup cannot find them.`)
  }
  const accessToken = await signAccess(key, sub, originJti, user.email, args.write)
  const server: Server = app.listen(args.port, () => {
    console.log(`local_assistant_mcp=http://localhost:${args.port}/mcp`)
    console.log(`grant_slug=${grant.slug}`)
    console.log(`grant_status=${grant.status}`)
    console.log(`grant_scope=${grant.scopeLevel}`)
    console.log(`write_setting=${args.write ? 'on' : 'unchanged'}`)
    console.log(`user=${user.email}`)
    console.log(`access_token=${accessToken}`)
  })
  const close = () => {
    server.close()
    void AppDataSource.destroy()
  }
  process.on('SIGINT', close)
  process.on('SIGTERM', close)
}

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? ''
  return entry.endsWith('devLocalAssistantMcp.ts') || entry.endsWith('devLocalAssistantMcp.js')
}

if (isDirectRun()) {
  void main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : 'Local assistant MCP failed to start'
    console.error(message)
    process.exitCode = 1
  })
}
