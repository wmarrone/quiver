import type { Request } from 'express'
import type { DataSource } from 'typeorm'
import {
  getApiPublicBaseUrl,
  getAuthSystemAuditOrgId,
  getAwsRegion,
  getCognitoAssistantAppClientId,
  getCognitoUserPoolId,
} from '../../config/env'
import { User } from '../../entities/User'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import { revokeRefreshToken } from '../auth/tokenExchange'
import type { CognitoAppClientCredentials } from '../auth/loadCognitoAppClient'
import { CognitoAccessTokenVerifier } from '../cognito/CognitoAccessTokenVerifier'
import { CognitoIdTokenVerifier } from '../cognito/tokenVerifier'
import type { PlatformSettingsService } from '../platformSettings/PlatformSettingsService'
import { clientIpFromRequest } from '../../util/request'
import {
  AssistantBearerAuthenticator,
  type BearerAuditEvent,
} from '../../middleware/assistantBearer'
import {
  AssistantGrantService,
  type AssistantAuditEvent,
  type AssistantAuditWriter,
  type AssistantCipher,
} from './AssistantGrantService'
import { AssistantOAuthTransactionService } from './AssistantOAuthTransactionService'
import { TypeOrmAssistantLimiter } from './assistantLimiter'
import { TypeOrmConfirmTokenStore } from './assistantConfirmToken'
import { TypeOrmDeactivateToken } from './assistantDeactivateToken'
import { TypeOrmWriteIdempotency } from './assistantWriteIdempotency'
import { TypeOrmAssistantUnitOfWork } from './typeormAssistantStore'

/** Audit through the request's writer. Connect is recorded by the caller after commit. */
export function auditWriterFromRequest(req: Request): AssistantAuditWriter {
  return {
    async record(event: AssistantAuditEvent) {
      if (req.audit == null) return
      await req.audit.log(
        {
          action: event.action,
          resourceType: 'assistant_oauth_grant',
          resourceId: event.resourceId,
          details: event.details,
          actorUserId: event.actorUserId,
          actorOrgId: event.actorOrgId,
          actingAsUserId: null,
        },
        null,
      )
    },
  }
}

function cipherFrom(encryptedFields: EncryptedFieldService): AssistantCipher {
  return {
    encrypt: (purpose, subject, plaintext) =>
      encryptedFields.encrypt(plaintext, { purpose, subject }),
    decrypt: (purpose, subject, ciphertext) =>
      encryptedFields.decrypt(ciphertext, { purpose, subject }),
  }
}

export type AssistantRuntime = {
  transactions: AssistantOAuthTransactionService
  grants: AssistantGrantService
  bearer: AssistantBearerAuthenticator
  idVerifier: CognitoIdTokenVerifier
  accessVerifier: CognitoAccessTokenVerifier
  credentials: CognitoAppClientCredentials
  limiter: TypeOrmAssistantLimiter
  writeIdempotency: TypeOrmWriteIdempotency
  deactivateTokens: TypeOrmDeactivateToken
  confirmTokens: TypeOrmConfirmTokenStore
}

export function createAssistantRuntime(options: {
  dataSource: DataSource
  encryptedFields: EncryptedFieldService
  platformSettings: PlatformSettingsService
  credentials: CognitoAppClientCredentials | null
  idVerifier?: CognitoIdTokenVerifier
  accessVerifier?: CognitoAccessTokenVerifier
  revokeCognitoRefresh?: (refreshToken: string) => Promise<void>
}): AssistantRuntime {
  // Boot refuses to start when the flag is already on and the secret is missing.
  // If the setting is turned on after this process started, token calls fail
  // closed on this placeholder client id instead of borrowing the SPA client.
  const credentials = options.credentials ?? {
    clientId: getCognitoAssistantAppClientId() ?? 'assistant-client-unset',
    clientSecret: null,
  }
  const uow = new TypeOrmAssistantUnitOfWork(options.dataSource)
  const cipher = cipherFrom(options.encryptedFields)
  const revokeCognito =
    options.revokeCognitoRefresh ??
    (async (refreshToken: string) => {
      await revokeRefreshToken(refreshToken, credentials)
    })
  const grants = new AssistantGrantService(uow, cipher, revokeCognito)
  const transactions = new AssistantOAuthTransactionService(
    uow,
    grants,
    cipher,
    revokeCognito,
    () => new Date(),
    async (userId) => {
      const user = await options.dataSource.getRepository(User).findOne({ where: { id: userId } })
      return user?.orgId ?? getAuthSystemAuditOrgId()
    },
  )
  const accessVerifier =
    options.accessVerifier ??
    CognitoAccessTokenVerifier.forUserPool({
      region: getAwsRegion(),
      userPoolId: getCognitoUserPoolId(),
      assistantClientId: credentials.clientId,
    })
  const idVerifier =
    options.idVerifier ??
    CognitoIdTokenVerifier.forUserPool({
      region: getAwsRegion(),
      userPoolId: getCognitoUserPoolId(),
      appClientId: credentials.clientId,
    })
  const limiter = new TypeOrmAssistantLimiter(options.dataSource)
  const bearerAudit = async (req: Request, event: BearerAuditEvent) => {
    if (event.action === 'assistant.api' && event.principal != null && req.audit != null) {
      await req.audit.log(
        {
          action: event.action,
          resourceType: 'assistant_oauth_grant',
          resourceId: event.resourceId,
          details: event.details,
          actingAsUserId: null,
        },
        event.principal,
      )
      return
    }
    await appendAuditEvent(
      options.dataSource,
      {
        action: event.action,
        actorUserId: event.actorUserId,
        actorOrgId: event.actorOrgId,
        resourceType: 'assistant_oauth_grant',
        resourceId: event.resourceId,
        details: event.details,
        ipAddress: clientIpFromRequest(req),
        requestPath: req.path,
        requestMethod: req.method,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      },
      event.principal != null ? { authn: event.principal.authn, request: req } : undefined,
    )
  }
  const bearer = new AssistantBearerAuthenticator({
    dataSource: options.dataSource,
    verifier: accessVerifier,
    grants,
    oauthClientId: credentials.clientId,
    flagOn: () => options.platformSettings.getAssistantMcp(),
    writeOn: () => options.platformSettings.getAssistantMcpWrite(),
    operatorOn: () => options.platformSettings.getAssistantMcpOperator(),
    mcpIpPerMinute: () => options.platformSettings.getAssistantMcpIpPerMinute(),
    limiter,
    audit: bearerAudit,
    resourceMetadataUrl: `${getApiPublicBaseUrl()}/.well-known/oauth-protected-resource`,
  })
  const writeIdempotency = new TypeOrmWriteIdempotency(options.dataSource)
  const deactivateTokens = new TypeOrmDeactivateToken(options.dataSource)
  const confirmTokens = new TypeOrmConfirmTokenStore(options.dataSource)
  return {
    transactions,
    grants,
    bearer,
    idVerifier,
    accessVerifier,
    credentials,
    limiter,
    writeIdempotency,
    deactivateTokens,
    confirmTokens,
  }
}
