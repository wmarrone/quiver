import type { IncomingMessage, ServerResponse } from 'node:http'
import { KMSClient } from '@aws-sdk/client-kms'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { S3Client } from '@aws-sdk/client-s3'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import type { RequestHandler } from 'express'
import express from 'express'
import session from 'express-session'
import helmet from 'helmet'
import type { DataSource } from 'typeorm'
import passport from 'passport'
import {
  getApiPublicBaseUrl,
  getAppFieldsKmsKeyArn,
  getAppVersion,
  getCognitoAppClientId,
  getAssistantOauthRedirectAllowlist,
  getCognitoUserPoolId,
  getEnvName,
  getAwsRegion,
  getSpaBaseUrl,
  getSessionCookieDomain,
  getSessionCookieName,
  getSessionCookieSecure,
  getGuestSessionCookieName,
  getGuestSessionMaxAgeMs,
  isCorsOriginAllowed,
} from './config/env'
import { createAuthRouter, type AuthRoutesDeps } from './routes/auth'
import { createGuestRouter } from './routes/guest'
import { createWorkflowsRouter } from './routes/workflows'
import { createQuestionnairesRouter } from './routes/questionnaires'
import { createConsentDocumentsRouter, createConsentRecordsRouter } from './routes/consent'
import { createLocationsRouter } from './routes/locations'
import { createOperatingUnitsRouter } from './routes/operatingUnits'
import { createLocationTagsRouter } from './routes/locationTags'
import { createContactsRouter } from './routes/contacts'
import { createVendorsRouter } from './routes/vendors'
import { createOrgProfileRouter } from './routes/orgProfile'
import { createEquipmentRouter } from './routes/equipment'
import { createVendorContractsRouter } from './routes/vendorContracts'
import { createOpsLicensesRouter } from './routes/opsLicenses'
import { createOpsScopeRouter } from './routes/opsScope'
import { createOperationalImportRouter } from './routes/operationalImport'
import { createDocumentsRouter } from './routes/documents'
import { createStaffRouter } from './routes/staff'
import { createExternalCredentialsRouter } from './routes/externalCredentials'
import { createBullseyeRouter } from './routes/bullseye'
import { createArrowSpeechIndexRouter } from './routes/arrowSpeechIndex'
import { createRptRouter } from './routes/rpt'
import { createOperatorBackgroundWorkRouter } from './routes/operatorBackgroundWork'
import { createOperatorRouter } from './routes/operator'
import { tryCreateInboundInboxStore } from './services/cdr/cdrInboundInboxService'
import type { SunoSplitObjectStore } from './services/cdr/sunoSplit/sunoSplitPorts'
import { serializedToolResultLength } from './mcp/mcpToolResult'
import { createVcpRouter } from './routes/vcp'
import { kpiHistoryLegend } from './services/kpiHistory/kpiHistoryLegend'
import { createFinancialDashboardRouter } from './routes/financialDashboard'
import { createArchimedesRouter } from './routes/archimedes'
import { createDefinitionsRouter } from './routes/definitions'
import { createCdrRouter } from './routes/cdr'
import { createOrgRelationshipsRouter } from './routes/orgRelationships'
import { createOrgsRouter } from './routes/orgs'
import { createMeRouter } from './routes/me'
import { createSunoSidecarRouter } from './routes/sunoSidecar'
import { createUsersRouter } from './routes/users'
import { createFeatureAssignmentsRouter } from './routes/featureAssignments'
import { createAuthDomainsApiRouter, createInternalAuthDomainsRouter } from './routes/authDomains'
import { createOperatorDocsRouter } from './routes/operatorDocs'
import { createMarketingRouter } from './routes/marketing'
import healthRouter from './routes/health'
import { createTypeOrmSessionStore } from './session/typeOrmSessionStore'
import type { CognitoAccessTokenVerifier } from './services/cognito/CognitoAccessTokenVerifier'
import { CognitoIdTokenVerifier } from './services/cognito/tokenVerifier'
import {
  createCognitoProvisioningService,
  type CognitoProvisioningService,
} from './services/cognito/CognitoProvisioningService'
import { SecretsLoader } from './services/secrets/SecretsLoader'
import { EncryptedFieldService } from './services/crypto/EncryptedFieldService'
import { PlatformSettingsService } from './services/platformSettings/PlatformSettingsService'
import { createNoahEsWebhookRouter } from './routes/noahEsWebhook'
import { NoahEsWebhookService } from './services/noahEs/NoahEsWebhookService'
import { createProductionNoahEsStack, noahEsFieldCipher } from './services/noahEs/noahEsProduction'
import { TypeOrmNoahEsStore } from './services/noahEs/noahEsStore'
import {
  createNoahEsSystemGrantAudit,
  runNoahEsEventPass,
} from './services/noahEs/noahEsEventDrain'
import { isAcceptingNewIngest } from './services/cdr/ingestRunRegistry'
import { getApiIngestLeaseHolder } from './services/cdr/orgIngestLease'
import {
  loadCognitoAppClientCredentials,
  type CognitoAppClientCredentials,
} from './services/auth/loadCognitoAppClient'
import {
  assistantClientIdFrom,
  loadCognitoAssistantAppClientCredentials,
} from './services/auth/loadCognitoAssistantAppClient'
import { createAssistantRuntime } from './services/assistant/assistantRuntime'
import { createAssistantAuthRouter } from './routes/assistantAuth'
import { createAssistantOauthRouter } from './routes/assistantOauthToken'
import { createAssistantDiscoveryRouter, createAssistantMcpRouter } from './routes/assistantMcp'
import { createAssistantGrantRouter } from './routes/assistantGrant'
import { registerPassportStrategies } from './services/auth/registerPassportStrategies'
import { AuthDomainSyncService } from './services/authDomainSync/AuthDomainSyncService'
import { AppDataSource } from './db/data-source'
import { createAuditContextMiddleware } from './middleware/auditContext'
import { createInvestorOriginWriteMiddleware } from './middleware/investorOriginWrite'
import { createOrgContextMiddleware } from './middleware/orgContext'
import { createImpersonationMiddleware } from './middleware/impersonation'
import { createPrincipalMiddleware } from './middleware/principal'
import { createDocumentStorageService } from './services/documents/DocumentStorageService'
import { resolveRefreshTokenEncryptionKey } from './services/auth/refreshTokenCipher'

/**
 * `Secure` flag — always on in production; set SESSION_COOKIE_SECURE=false for local plain-HTTP dev.
 * `secure` is a getter so a harness can set that env after this module loads and still have
 * session middleware and clearCookie see it. A plain property would freeze the value at import.
 */
export const sessionCookieConfig = {
  httpOnly: true as const,
  get secure(): boolean {
    return getSessionCookieSecure()
  },
  sameSite: 'lax' as const,
  path: '/' as const,
}

export type CreateAppOptions = {
  dataSource: DataSource
  secrets: SecretsLoader
  secretsManagerClient: SecretsManagerClient
  /** Org-scoped field encryption (ADR-0005). Constructed in bootstrap or by the test harness. */
  encryptedFields: EncryptedFieldService
  /**
   * Integration/E2E only: skip live Cognito JWKS and inject a mock provisioning service.
   * When set, both overrides must be provided.
   */
  cognitoTestOverrides?: {
    idTokenVerifier: CognitoIdTokenVerifier
    cognitoProvisioning: CognitoProvisioningService
    accessVerifier?: CognitoAccessTokenVerifier
    /** Assistant ID tokens use the assistant client as audience, not the SPA client. */
    assistantIdVerifier?: CognitoIdTokenVerifier
    /** When set, this process uses these assistant credentials instead of the loaded Cognito client. */
    assistantCredentials?: CognitoAppClientCredentials
    /** Integration/E2E only: observe or stub post-commit Cognito refresh-token revocations. */
    assistantRevokeCognitoRefresh?: (refreshToken: string) => Promise<void>
  }
  /** Optional override for tests; otherwise constructed from AWS default credential chain. */
  documentStorage?: ReturnType<typeof createDocumentStorageService>
  /** Optional Suno inbound inbox store override for tests; otherwise derived from env. */
  inboundInboxStore?: SunoSplitObjectStore | null
  /** Optional DB health probe override for `/api/operator/status` tests (`database_down`). */
  platformStatusDbProbe?: () => Promise<boolean>
}

/**
 * `SESSION_SECRET` (≥32 chars) or Secrets Manager value for `quiver/{env}/session-secret`.
 */
export async function resolveSessionMaterial(
  secrets: SecretsLoader,
  envName: string,
): Promise<{ sessionSecret: string; stateSigningSecret: string }> {
  if (process.env.SESSION_SECRET != null && process.env.SESSION_SECRET.length >= 32) {
    return {
      sessionSecret: process.env.SESSION_SECRET,
      stateSigningSecret: process.env.SESSION_SECRET,
    }
  }
  const s = await secrets.getSecretString(SecretsLoader.secretNameSessionSecret(envName))
  return { sessionSecret: s, stateSigningSecret: s }
}

export async function createApp(
  opts: CreateAppOptions,
): Promise<{ app: ReturnType<typeof express> }> {
  const { dataSource, secrets, secretsManagerClient, encryptedFields } = opts
  const envName = getEnvName()
  const { sessionSecret, stateSigningSecret } = await resolveSessionMaterial(secrets, envName)
  const cognitoAppClient = await loadCognitoAppClientCredentials(secrets, envName)
  const loadedAssistantCredentials = await loadCognitoAssistantAppClientCredentials(
    secrets,
    envName,
  )
  const assistantCredentials =
    opts.cognitoTestOverrides?.assistantCredentials ?? loadedAssistantCredentials
  const assistantClientId = assistantClientIdFrom(assistantCredentials)
  const idTokenVerifier =
    opts.cognitoTestOverrides?.idTokenVerifier ??
    CognitoIdTokenVerifier.forUserPool({
      region: getAwsRegion(),
      userPoolId: getCognitoUserPoolId(),
      appClientId: cognitoAppClient.clientId,
    })
  const prov =
    opts.cognitoTestOverrides?.cognitoProvisioning ??
    createCognitoProvisioningService(
      getAwsRegion(),
      getCognitoUserPoolId(),
      getCognitoAppClientId(),
      undefined,
      assistantClientId,
    )
  const authDomainSync = new AuthDomainSyncService(dataSource, prov, encryptedFields)
  try {
    const { repaired, errors } = await authDomainSync.repairAppClientIdpAttachments({
      trigger: 'boot',
    })
    for (const r of repaired) {
      void process.stderr.write(`auth: re-attached ${r.cognitoIdpName} for auth_domain ${r.slug}\n`)
    }
    for (const e of errors) {
      void process.stderr.write(
        `auth: failed to re-attach ${e.cognitoIdpName} for auth_domain ${e.slug}: ${e.message}\n`,
      )
    }
  } catch {
    // Local dev / tests without AWS — repair is best-effort at boot
  }
  await registerPassportStrategies({
    passport,
    dataSource,
    authDomainSync,
  })

  const app = express()
  const trustProxy = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true'
  if (trustProxy) {
    app.set('trust proxy', 1)
  }
  // Stamp every response with the running build version and env. Cheap signal
  // for `curl -I` debugging ("am I hitting the deploy I think I am?") and
  // for the smoke runner. Mounted before cors() so the header is set on
  // CORS preflight responses too. The actual values come from the QUIVER_*
  // env vars set by Terraform on the ECS task definition.
  const appVersion = getAppVersion()
  app.use((_req, res, next) => {
    res.setHeader('X-Quiver-Version', appVersion)
    res.setHeader('X-Quiver-Env', envName)
    next()
  })
  // Baseline HTTP security headers. CSP disabled (API returns JSON only);
  // crossOriginResourcePolicy disabled so credentialed CORS continues to work.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: false,
    }),
  )
  // Cross-origin browser calls from the SPA (e.g. app.arwaud.com -> api.arwaud.com)
  // require explicit CORS headers. Mount before session/passport so preflight
  // OPTIONS requests short-circuit without paying the cost of session lookup.
  // `credentials: true` is required because the api-client uses
  // `fetch(..., { credentials: 'include' })` to round-trip the session cookie.
  // exposedHeaders lets browser JS read the X-Quiver-* headers above via
  // `fetch(...).headers.get('x-quiver-version')`.
  app.use(
    cors((req, callback) => {
      const origin = req.header('Origin')
      // Non-browser clients (curl, server-side) omit Origin
      const allowed = origin == null ? true : isCorsOriginAllowed(origin, req.path)
      callback(null, {
        origin: allowed,
        credentials: true,
        exposedHeaders: ['X-Quiver-Version', 'X-Quiver-Env'],
      })
    }),
  )
  app.use(cookieParser())
  const store = createTypeOrmSessionStore(dataSource)
  const sessionName = getSessionCookieName()
  const cookieDomain = getSessionCookieDomain()
  const sessionMw = session({
    name: sessionName,
    store,
    secret: sessionSecret,
    resave: false,
    // Reset cookie + store TTL on every authenticated response so active use
    // extends the session (idle wall-clock from last request, not from login).
    rolling: true,
    saveUninitialized: false,
    cookie: {
      ...sessionCookieConfig,
      maxAge: 24 * 60 * 60 * 1000,
      ...(cookieDomain != null ? { domain: cookieDomain } : {}),
    },
  }) as RequestHandler
  app.use(['/auth', '/api'], sessionMw)
  app.use(['/auth', '/api'], passport.initialize() as RequestHandler)
  app.use(['/auth', '/api'], passport.session() as RequestHandler)

  const guestSessionName = getGuestSessionCookieName()
  const guestSessionMw = session({
    name: guestSessionName,
    store,
    secret: sessionSecret,
    resave: false,
    // Guest idle TTL is rolling (see docs/guest-workflow-platform.md).
    rolling: true,
    saveUninitialized: false,
    cookie: {
      ...sessionCookieConfig,
      maxAge: getGuestSessionMaxAgeMs(),
      // Host-only: no domain attribute for guest cookies
    },
  }) as RequestHandler

  getAssistantOauthRedirectAllowlist()
  const platformSettings = new PlatformSettingsService(dataSource)
  if (assistantCredentials == null && (await platformSettings.getAssistantMcp())) {
    throw new Error(
      'platform.assistant_mcp is enabled but the assistant Cognito client secret is missing',
    )
  }
  const assistant = createAssistantRuntime({
    dataSource,
    encryptedFields,
    platformSettings,
    credentials: assistantCredentials,
    ...(opts.cognitoTestOverrides?.accessVerifier != null
      ? { accessVerifier: opts.cognitoTestOverrides.accessVerifier }
      : {}),
    ...(opts.cognitoTestOverrides?.assistantIdVerifier != null
      ? { idVerifier: opts.cognitoTestOverrides.assistantIdVerifier }
      : {}),
    ...(opts.cognitoTestOverrides?.assistantRevokeCognitoRefresh != null
      ? { revokeCognitoRefresh: opts.cognitoTestOverrides.assistantRevokeCognitoRefresh }
      : {}),
  })
  const noahStack = createProductionNoahEsStack({
    dataSource,
    secrets,
    encryptedFields,
  })
  const noahWebhooks = new NoahEsWebhookService({
    dataSource,
    store: new TypeOrmNoahEsStore(dataSource),
    cipher: noahEsFieldCipher(encryptedFields),
    webhookMaxPerConnectionHour: async () =>
      (await platformSettings.getNoahEs()).webhookMaxPerConnectionHour,
  })
  app.use(
    '/webhooks/noah-es',
    createNoahEsWebhookRouter({
      webhooks: noahWebhooks,
      kick: (connectionSlug) => {
        if (!isAcceptingNewIngest()) return
        void platformSettings
          .getNoahEs()
          .then((group) =>
            runNoahEsEventPass({
              dataSource,
              holder: getApiIngestLeaseHolder(),
              connectionSlug,
              settings: {
                claimBatch: group.eventDrainClaimBatch,
                collapseThreshold: group.eventBurstCollapseThreshold,
                eventCap: group.maxConcurrentEventDrains,
                collapseCap: group.maxConcurrentCollapses,
              },
              api: { fetchEventResource: (url) => noahStack.api.fetchEventResource(url) },
              harvest: {
                persistPatient: (patient) => noahStack.harvest.persistPatient(patient),
                runCollapse: (orgSlug, orgId, lease) =>
                  noahStack.harvest.runCollapse(orgSlug, orgId, lease),
              },
              connections: {
                readGrantForHarvest: (orgSlug, trigger) =>
                  noahStack.connection.readGrantForHarvest(
                    orgSlug,
                    createNoahEsSystemGrantAudit(dataSource, trigger ?? 'event_drain'),
                    { trigger: trigger ?? 'event_drain' },
                  ),
                readSavedGrant: (orgSlug) => noahStack.connection.readSavedGrant(orgSlug),
              },
            }),
          )
          .catch((err: unknown) => {
            console.error('NOAH ES event kick failed', err instanceof Error ? err.name : 'error')
          })
      },
    }),
  )
  app.use(express.json())
  app.use(createAuditContextMiddleware(dataSource))
  const apiPrincipalStack = [
    createPrincipalMiddleware(dataSource, assistant.bearer),
    createImpersonationMiddleware(dataSource),
    createOrgContextMiddleware(dataSource),
  ]
  const authDomainRouteDeps = {
    dataSource,
    secrets,
    secretsManagerClient,
    encryptedFields,
    cognito: prov,
    platformSettings,
  }
  app.use('/api', ...apiPrincipalStack, createInvestorOriginWriteMiddleware())
  app.use(
    '/api/me',
    createAssistantGrantRouter({
      dataSource,
      grants: assistant.grants,
      platformSettings,
      oauthClientId: assistant.credentials.clientId,
    }),
  )
  app.use('/api/me', createMeRouter(dataSource))
  app.use('/api/suno/sidecar', createSunoSidecarRouter(dataSource))
  app.use('/api/orgs', createOrgsRouter(authDomainRouteDeps))
  app.use('/api/auth-domains', createAuthDomainsApiRouter(authDomainRouteDeps))
  app.use('/api/internal', createInternalAuthDomainsRouter(authDomainRouteDeps))
  app.use('/api/org-relationships', createOrgRelationshipsRouter(dataSource))
  app.use(
    '/api/users',
    createUsersRouter(dataSource, {
      onGrantsRevoked: (revoked) => assistant.grants.revokeCognitoAfterTx(revoked),
    }),
  )
  app.use('/api/feature-assignments', createFeatureAssignmentsRouter(dataSource))
  app.use('/api/locations', createLocationsRouter(dataSource))
  app.use('/api/operating-units', createOperatingUnitsRouter(dataSource))
  app.use('/api/location-tags', createLocationTagsRouter(dataSource))
  app.use('/api/contacts', createContactsRouter(dataSource))
  app.use('/api/vendors', createVendorsRouter(dataSource))
  app.use('/api/org-profile', createOrgProfileRouter(dataSource))
  app.use('/api/equipment', createEquipmentRouter(dataSource))
  app.use('/api/vendor-contracts', createVendorContractsRouter(dataSource))
  app.use('/api/ops-licenses', createOpsLicensesRouter(dataSource))
  app.use('/api/ops-scope', createOpsScopeRouter(dataSource))
  app.use('/api/operational/import', createOperationalImportRouter(dataSource))
  const documentStorage =
    opts.documentStorage ?? createDocumentStorageService(new S3Client({ region: getAwsRegion() }))
  app.use('/api/documents', createDocumentsRouter(dataSource, documentStorage))
  app.use('/api/staff', createStaffRouter(dataSource))
  app.use(
    '/api/external-credentials',
    createExternalCredentialsRouter({ dataSource, encryptedFields }),
  )
  app.use('/api/cdr', createCdrRouter({ dataSource, encryptedFields, platformSettings }))
  app.use('/api/bullseye', createBullseyeRouter(dataSource, platformSettings))
  app.use('/api/arrow-speech-index', createArrowSpeechIndexRouter(dataSource))
  app.use(
    '/api/vcp',
    createVcpRouter(dataSource, {
      sessionSecret,
      measureKpiHistory: (body) =>
        serializedToolResultLength({ ...body, kpis: kpiHistoryLegend(body) }),
    }),
  )
  app.use('/api/financial', createFinancialDashboardRouter(dataSource, platformSettings))
  app.use('/api/archimedes', createArchimedesRouter(dataSource))
  app.use('/api/definitions', createDefinitionsRouter(dataSource))
  app.use('/api/rpt', createRptRouter(dataSource))
  app.use('/api/operator/background-work', createOperatorBackgroundWorkRouter(dataSource))
  app.use(
    '/api/operator',
    createOperatorRouter({
      dataSource,
      platformSettings,
      inboundInboxStore:
        opts.inboundInboxStore !== undefined
          ? opts.inboundInboxStore
          : tryCreateInboundInboxStore(),
      dbProbe: opts.platformStatusDbProbe,
    }),
  )
  app.use('/api/workflows', createWorkflowsRouter(dataSource))
  app.use('/api/marketing', createMarketingRouter(dataSource, encryptedFields))
  app.use('/api/questionnaires', createQuestionnairesRouter(dataSource))
  app.use('/api/consent-documents', createConsentDocumentsRouter(dataSource))
  app.use('/api/consent-records', createConsentRecordsRouter(dataSource))
  app.use('/api/operator-docs', createOperatorDocsRouter())

  const authDeps: AuthRoutesDeps = {
    dataSource,
    stateSigningSecret,
    refreshTokenEncryptionKey: resolveRefreshTokenEncryptionKey(sessionSecret),
    idTokenVerifier,
    cognitoAppClient,
    callbackRedirectUri: `${getApiPublicBaseUrl()}/auth/callback`,
    spaBaseUrl: getSpaBaseUrl(),
  }
  app.use(healthRouter)
  app.use(
    '/auth/assistant',
    createAssistantAuthRouter({
      dataSource,
      transactions: assistant.transactions,
      grants: assistant.grants,
      idVerifier: assistant.idVerifier,
      accessVerifier: assistant.accessVerifier,
      credentials: assistant.credentials,
      limiter: assistant.limiter,
      sessionSecret,
      flagOn: () => platformSettings.getAssistantMcp(),
      writeOn: () => platformSettings.getAssistantMcpWrite(),
      operatorOn: () => platformSettings.getAssistantMcpOperator(),
    }),
  )
  app.use(
    '/assistant/oauth',
    createAssistantOauthRouter({
      dataSource,
      transactions: assistant.transactions,
      grants: assistant.grants,
      credentials: assistant.credentials,
      limiter: assistant.limiter,
      flagOn: () => platformSettings.getAssistantMcp(),
    }),
  )
  app.use(
    '/.well-known',
    createAssistantDiscoveryRouter({
      flagOn: () => platformSettings.getAssistantMcp(),
      writeOn: () => platformSettings.getAssistantMcpWrite(),
    }),
  )
  app.use(
    '/mcp',
    createAssistantMcpRouter({
      handle: (req, res, next) => {
        const dispatch = app as unknown as (
          innerReq: IncomingMessage,
          innerRes: ServerResponse,
          innerNext: (err?: unknown) => void,
        ) => void
        dispatch(req, res, next)
      },
      bearer: assistant.bearer,
      limiter: assistant.limiter,
      flagOn: () => platformSettings.getAssistantMcp(),
      writeOn: () => platformSettings.getAssistantMcpWrite(),
      callUserPerMinute: () => platformSettings.getAssistantMcpUserPerMinute(),
      writePerMinute: () => platformSettings.getAssistantMcpWritePerMinute(),
      writePerDay: () => platformSettings.getAssistantMcpWritePerDay(),
      deactivatePerHour: () => platformSettings.getAssistantMcpDeactivatePerHour(),
      writeIdempotency: assistant.writeIdempotency,
      deactivateTokens: assistant.deactivateTokens,
      confirmTokens: assistant.confirmTokens,
      dataSource,
      platformSettings,
      grants: assistant.grants,
      oauthClientId: assistant.credentials.clientId,
    }),
  )
  app.use('/auth', createAuthRouter(authDeps))
  app.use('/guest', guestSessionMw, createGuestRouter(dataSource))

  return { app }
}

export async function bootstrapWithDefaultDataSource(): Promise<{
  app: ReturnType<typeof express>
}> {
  const region = getAwsRegion()
  const secretsManagerClient = new SecretsManagerClient({ region })
  const secrets = new SecretsLoader(secretsManagerClient)
  const encryptedFields = new EncryptedFieldService({
    kms: new KMSClient({ region }),
    keyArn: getAppFieldsKmsKeyArn(),
    env: getEnvName(),
  })
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize()
  }
  return createApp({ dataSource: AppDataSource, secrets, secretsManagerClient, encryptedFields })
}
