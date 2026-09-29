import type { NoahEsConnectionResponse, NoahEsGrantSummary, NoahEsSource } from '@quiver/types'
import { isPracticeOrgTypeCode } from '@quiver/types'
import type { NoahEsAuthorizationRequest } from '../../entities/NoahEsAuthorizationRequest'
import type { NoahEsConnection } from '../../entities/NoahEsConnection'
import type { FieldPurpose } from '../crypto/EncryptedFieldService'
import { PlaintextTooLargeError } from '../crypto/EncryptedFieldService'
import { allowlistedHttpsUrl, allowlistedPortalUrl } from './allowlist'
import {
  applyNoahEsTransition,
  createNoahEsConnectionShell,
  createNoahEsRequestShell,
  emptyNoahEsOperatorStatus,
  NOAH_ES_TOKEN_TTL_MS,
} from './applyNoahEsTransition'
import { buildNoahEsAppConnectionRequestBody } from './buildNoahEsAppConnectionRequestBody'
import { collectGrantItems, grantItemsHadGranted, type NoahEsGrantItem } from './grantSnapshot'
import { NoahEsClientCredentialsRejected, NoahEsUpstreamError } from './NoahEsApiClient'
import type { NoahEsApiClientPort } from './NoahEsApiClient'
import {
  NOAH_ES_APP_CONNECTION_MAX,
  NOAH_ES_APP_CONNECTION_WINDOW_MS,
  NOAH_ES_SUBMIT_MAX,
  NOAH_ES_SUBMIT_WINDOW_MS,
  type NoahEsStore,
} from './noahEsStore'

const TENANT_ID_PATTERN = /^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$/

/** Trim, require a canonical GUID, store lowercase. Anything else is rejected before HIMSA. */
export function normalizeNoahEsTenantId(raw: string): string | null {
  const trimmed = raw.trim()
  if (!TENANT_ID_PATTERN.test(trimmed)) {
    return null
  }
  return trimmed.toLowerCase()
}

/** Stable X-Idempotent-ID. HIMSA requires at least 30 characters. */
export function noahEsIdempotencyKey(connectionSlug: string, tenantId: string): string {
  return `noah-es-${connectionSlug}-${tenantId}`
}

export class NoahEsNotPracticeError extends Error {
  readonly code = 'NOAH_ES_NOT_PRACTICE'
  constructor() {
    super('Organization is not a practice')
    this.name = 'NoahEsNotPracticeError'
  }
}

export class NoahEsOrgNotFoundError extends Error {
  readonly code = 'NOAH_ES_ORG_NOT_FOUND'
  constructor() {
    super('Organization was not found')
    this.name = 'NoahEsOrgNotFoundError'
  }
}

export class NoahEsInvalidTenantError extends Error {
  readonly code = 'NOAH_ES_INVALID_TENANT'
  constructor() {
    super('Tenant ID is not a GUID')
    this.name = 'NoahEsInvalidTenantError'
  }
}

export class NoahEsTenantConflictError extends Error {
  readonly code = 'NOAH_ES_TENANT_CONFLICT'
  constructor(readonly connection: NoahEsConnectionResponse) {
    super('This practice is already bound to a tenant')
    this.name = 'NoahEsTenantConflictError'
  }
}

export class NoahEsSubmitRateLimitedError extends Error {
  readonly code = 'NOAH_ES_SUBMIT_RATE_LIMIT'
  constructor() {
    super('Too many NOAH ES connection attempts')
    this.name = 'NoahEsSubmitRateLimitedError'
  }
}

export class NoahEsHimsaRejectedError extends Error {
  readonly code = 'NOAH_ES_HIMSA_REJECTED'
  constructor() {
    super("We couldn't start the connection. Check the tenant ID and try again.")
    this.name = 'NoahEsHimsaRejectedError'
  }
}

export class NoahEsSystemTokenRejectedError extends Error {
  readonly code = 'NOAH_ES_SYSTEM_TOKEN_REJECTED'
  constructor() {
    super('HIMSA rejected the app credentials')
    this.name = 'NoahEsSystemTokenRejectedError'
  }
}

/** The post did not finish. The claim stays so the same tenant ID can be submitted again. */
export class NoahEsSubmitIncompleteError extends Error {
  readonly code = 'NOAH_ES_SUBMIT_INCOMPLETE'
  constructor(readonly tenantId: string) {
    super('NOAH ES did not finish the request')
    this.name = 'NoahEsSubmitIncompleteError'
  }
}

export type NoahEsFieldCipher = {
  encrypt(plaintext: string, purpose: FieldPurpose, subject: string): Promise<string>
  decrypt(ciphertext: string, purpose: FieldPurpose, subject: string): Promise<string>
}

export type NoahEsAuditEvent = {
  action: string
  resourceType: string
  resourceId: number
  actorUserId: number | null
  actorOrgId: number
  requestSlug: string
  outcome: string
  /** Normalized tenant ID. Omitted when the submitted value was not a valid GUID. */
  tenantId?: string
}

export type NoahEsAuditFn = (event: NoahEsAuditEvent) => Promise<void>

export type NoahEsRuntimeConfig = {
  apiBaseUrl: string
  apiHosts: readonly string[]
  portalHosts: readonly string[]
}

export type NoahEsServiceDeps = {
  store: NoahEsStore
  cipher: NoahEsFieldCipher
  api: NoahEsApiClientPort
  config: NoahEsRuntimeConfig
  now?: () => Date
}

const noopAudit: NoahEsAuditFn = async () => {}

export class NoahEsConnectionService {
  constructor(private readonly deps: NoahEsServiceDeps) {}

  async getOperatorStatus(
    orgSlug: string,
    audit: NoahEsAuditFn = noopAudit,
  ): Promise<NoahEsConnectionResponse> {
    const org = await this.requirePractice(orgSlug)
    const connection = await this.deps.store.findConnectionByOrgId(org.id)
    if (connection == null) {
      const dto = emptyDto(org.slug)
      await audit({
        action: 'noah_es.connection.view',
        resourceType: 'noah_es_connection',
        resourceId: org.id,
        actorUserId: null,
        actorOrgId: org.id,
        requestSlug: org.slug,
        outcome: dto.operatorStatus,
      })
      return dto
    }
    const request = await this.deps.store.findLatestRequest(connection.id)
    const summary = await this.summaryFor(connection)
    const dto = toDto(org.slug, connection, request, summary, this.portalFor(request))
    await audit({
      action: 'noah_es.connection.view',
      resourceType: 'noah_es_connection',
      resourceId: connection.id,
      actorUserId: null,
      actorOrgId: org.id,
      requestSlug: request?.slug ?? connection.slug,
      outcome: dto.operatorStatus,
    })
    return dto
  }

  /**
   * Operator submit. The caller is already a platform operator with PHI access.
   * One AppConnection post per claimed tenant. A posted connection is not connected.
   */
  async start(
    orgSlug: string,
    actorUserId: number,
    rawTenantId: string,
    audit: NoahEsAuditFn = noopAudit,
  ): Promise<NoahEsConnectionResponse> {
    const org = await this.requirePractice(orgSlug)
    const tenantId = normalizeNoahEsTenantId(rawTenantId)
    if (tenantId == null) {
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: org.id,
        requestSlug: org.slug,
        outcome: 'invalid_format',
      })
      throw new NoahEsInvalidTenantError()
    }
    const submitAllowed = await this.deps.store.consumeRate(
      `noah-es-submit:${actorUserId}:${org.id}`,
      NOAH_ES_SUBMIT_MAX,
      NOAH_ES_SUBMIT_WINDOW_MS,
    )
    if (!submitAllowed) {
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: org.id,
        requestSlug: org.slug,
        outcome: 'rate_limited',
        tenantId,
      })
      throw new NoahEsSubmitRateLimitedError()
    }
    const connection = await this.ensureConnection(org.id)
    const claimed = await this.deps.store.claimTenant(connection.id, tenantId)
    if (!claimed) {
      const fresh = (await this.deps.store.findConnectionById(connection.id)) ?? connection
      const request = await this.deps.store.findLatestRequest(fresh.id)
      const dto = await this.dtoFor(org.slug, fresh, request)
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: fresh.id,
        requestSlug: request?.slug ?? fresh.slug,
        outcome: 'refused_other_tenant',
        tenantId,
      })
      throw new NoahEsTenantConflictError(dto)
    }
    connection.claimedTenantId = tenantId
    const request = await this.ensureRequest(connection)
    const storedPortal = this.portalFor(request)
    if (connection.tenantId === tenantId && storedPortal != null) {
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: connection.id,
        requestSlug: request.slug,
        outcome: 'reused',
        tenantId,
      })
      return this.dtoFor(org.slug, connection, request)
    }
    if (this.deps.config.apiBaseUrl.length === 0) {
      await this.releaseClaim(connection, tenantId)
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: connection.id,
        requestSlug: request.slug,
        outcome: 'upstream_failed',
        tenantId,
      })
      throw new NoahEsSubmitIncompleteError(tenantId)
    }
    const idempotencyKey = await this.ensureIdempotencyKey(request, connection.slug, tenantId)
    const postAllowed = await this.deps.store.consumeRate(
      'noah-es-app-connection',
      NOAH_ES_APP_CONNECTION_MAX,
      NOAH_ES_APP_CONNECTION_WINDOW_MS,
    )
    if (!postAllowed) {
      console.error('[noah-es] app-connection ceiling')
      await this.releaseClaim(connection, tenantId)
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: connection.id,
        requestSlug: request.slug,
        outcome: 'rate_limited',
        tenantId,
      })
      throw new NoahEsSubmitRateLimitedError()
    }
    const body = buildNoahEsAppConnectionRequestBody()
    let posted: { appConnectionId: string; appPortalUrl: string }
    try {
      posted = await this.deps.api.appConnectionRequest({
        apiBaseUrl: this.deps.config.apiBaseUrl,
        tenantId,
        body,
        idempotencyKey,
      })
    } catch (err) {
      if (err instanceof NoahEsClientCredentialsRejected) {
        await this.deps.store.recordUnconnectedFailure(connection.id, tenantId)
        await this.auditSubmit(audit, {
          orgId: org.id,
          actorUserId,
          resourceId: connection.id,
          requestSlug: request.slug,
          outcome: 'system_token_rejected',
          tenantId,
        })
        throw new NoahEsSystemTokenRejectedError()
      }
      if (err instanceof NoahEsUpstreamError && (err.status === 400 || err.status === 404)) {
        await this.releaseClaim(connection, tenantId)
        await this.auditSubmit(audit, {
          orgId: org.id,
          actorUserId,
          resourceId: connection.id,
          requestSlug: request.slug,
          outcome: 'himsa_rejected',
          tenantId,
        })
        throw new NoahEsHimsaRejectedError()
      }
      if (err instanceof NoahEsUpstreamError) {
        await this.auditSubmit(audit, {
          orgId: org.id,
          actorUserId,
          resourceId: connection.id,
          requestSlug: request.slug,
          outcome: 'upstream_failed',
          tenantId,
        })
        throw new NoahEsSubmitIncompleteError(tenantId)
      }
      throw err
    }
    const portal = allowlistedPortalUrl(posted.appPortalUrl, this.deps.config.portalHosts)
    if (portal == null) {
      await this.releaseClaim(connection, tenantId)
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: connection.id,
        requestSlug: request.slug,
        outcome: 'himsa_rejected',
        tenantId,
      })
      throw new NoahEsHimsaRejectedError()
    }
    connection.tenantId = tenantId
    connection.apiBaseUrl = this.deps.config.apiBaseUrl
    connection.appConnectionId = posted.appConnectionId
    connection.lastFailureCode = null
    request.appPortalUrl = portal.toString()
    applyNoahEsTransition(connection, request, { kind: 'pending_himsa', now: this.now() })
    await this.deps.store.saveConnection(connection)
    await this.deps.store.saveRequest(request)
    await this.auditSubmit(audit, {
      orgId: org.id,
      actorUserId,
      resourceId: connection.id,
      requestSlug: request.slug,
      outcome: 'posted',
      tenantId,
    })
    return this.dtoFor(org.slug, connection, request)
  }

  async refresh(
    orgSlug: string,
    audit: NoahEsAuditFn = noopAudit,
  ): Promise<NoahEsConnectionResponse> {
    const org = await this.requirePractice(orgSlug)
    const connection = await this.deps.store.findConnectionByOrgId(org.id)
    if (connection == null || connection.tenantId == null || connection.apiBaseUrl == null) {
      throw new NoahEsUpstreamError()
    }
    const apiUrl = allowlistedHttpsUrl(connection.apiBaseUrl, this.deps.config.apiHosts)
    if (apiUrl == null) {
      throw new NoahEsUpstreamError()
    }
    const request = await this.deps.store.findLatestRequest(connection.id)
    let result: Awaited<ReturnType<NoahEsApiClientPort['getCurrentDataAccess']>>
    try {
      result = await this.deps.api.getCurrentDataAccess({
        apiBaseUrl: apiUrl.toString().replace(/\/$/, ''),
        tenantId: connection.tenantId,
      })
    } catch (err) {
      if (err instanceof NoahEsUpstreamError || err instanceof NoahEsClientCredentialsRejected) {
        throw new NoahEsUpstreamError()
      }
      throw err
    }
    const now = this.now()
    const prior = await this.priorGranted(connection)
    if (result.status === 404) {
      applyNoahEsTransition(connection, request, {
        kind: 'himsa_not_found',
        priorHadGranted: prior,
        now,
      })
      connection.grantSnapshotFetchedAt = now
      await this.deps.store.saveConnection(connection)
      if (request != null) {
        await this.deps.store.saveRequest(request)
      }
    } else {
      const items = collectGrantItems(result.body)
      if (items.length > 0) {
        await this.replaceSnapshot(connection, result.body)
        applyNoahEsTransition(connection, request, {
          kind: 'grant',
          items,
          priorHadGranted: prior,
          now,
        })
        connection.grantSnapshotFetchedAt = now
        await this.deps.store.saveConnection(connection)
        if (request != null) {
          await this.deps.store.saveRequest(request)
        }
      }
    }
    const summary = await this.summaryFor(connection)
    const latest = request ?? (await this.deps.store.findLatestRequest(connection.id))
    await audit({
      action: 'noah_es.grant.refresh',
      resourceType: 'noah_es_connection',
      resourceId: connection.id,
      actorUserId: null,
      actorOrgId: org.id,
      requestSlug: latest?.slug ?? connection.slug,
      outcome: connection.operatorStatus,
    })
    return toDto(org.slug, connection, latest, summary, this.portalFor(latest))
  }

  private async ensureConnection(orgId: number): Promise<NoahEsConnection> {
    const existing = await this.deps.store.findConnectionByOrgId(orgId)
    if (existing != null) {
      return existing
    }
    try {
      return await this.deps.store.saveConnection(createNoahEsConnectionShell(orgId))
    } catch {
      const again = await this.deps.store.findConnectionByOrgId(orgId)
      if (again != null) {
        return again
      }
      throw new NoahEsUpstreamError()
    }
  }

  private async ensureRequest(connection: NoahEsConnection): Promise<NoahEsAuthorizationRequest> {
    const latest = await this.deps.store.findLatestRequest(connection.id)
    if (
      latest != null &&
      (latest.tokenState === 'issued' || latest.tokenState === 'pending_himsa')
    ) {
      return latest
    }
    const request = createNoahEsRequestShell({
      connectionId: connection.id,
      orgId: connection.orgId,
      tokenHash: null,
      tokenExpiresAt: new Date(this.now().getTime() + NOAH_ES_TOKEN_TTL_MS),
    })
    return this.deps.store.saveRequest(request)
  }

  private async ensureIdempotencyKey(
    request: NoahEsAuthorizationRequest,
    connectionSlug: string,
    tenantId: string,
  ): Promise<string> {
    const derived = noahEsIdempotencyKey(connectionSlug, tenantId)
    if (request.idempotencyKey !== derived) {
      request.idempotencyKey = derived
      await this.deps.store.saveRequest(request)
    }
    return derived
  }

  private async releaseClaim(connection: NoahEsConnection, tenantId: string): Promise<void> {
    await this.deps.store.clearClaim(connection.id, tenantId)
    if (connection.claimedTenantId === tenantId) {
      connection.claimedTenantId = null
    }
  }

  private portalFor(request: { appPortalUrl: string | null } | null): string | null {
    if (request?.appPortalUrl == null) {
      return null
    }
    return (
      allowlistedPortalUrl(request.appPortalUrl, this.deps.config.portalHosts)?.toString() ?? null
    )
  }

  private async dtoFor(
    practiceSlug: string,
    connection: NoahEsConnection,
    request: NoahEsAuthorizationRequest | null,
  ): Promise<NoahEsConnectionResponse> {
    const summary = await this.summaryFor(connection)
    return toDto(practiceSlug, connection, request, summary, this.portalFor(request))
  }

  private async auditSubmit(
    audit: NoahEsAuditFn,
    input: {
      orgId: number
      actorUserId: number
      resourceId: number
      requestSlug: string
      outcome: string
      tenantId?: string
    },
  ): Promise<void> {
    await audit({
      action: 'noah_es.connection.submit',
      resourceType: 'noah_es_connection',
      resourceId: input.resourceId,
      actorUserId: input.actorUserId,
      actorOrgId: input.orgId,
      requestSlug: input.requestSlug,
      outcome: input.outcome,
      ...(input.tenantId != null ? { tenantId: input.tenantId } : {}),
    })
  }

  private async requirePractice(orgSlug: string) {
    const org = await this.deps.store.findOrgBySlug(orgSlug)
    if (org == null) {
      throw new NoahEsOrgNotFoundError()
    }
    if (!isPracticeOrgTypeCode(org.type)) {
      throw new NoahEsNotPracticeError()
    }
    return org
  }

  private async priorGranted(connection: {
    grantSnapshotCiphertext: string | null
    slug: string
  }): Promise<boolean> {
    if (connection.grantSnapshotCiphertext == null) {
      return false
    }
    const json = await this.deps.cipher.decrypt(
      connection.grantSnapshotCiphertext,
      'noah_es_connection.grant_snapshot',
      connection.slug,
    )
    return grantItemsHadGranted(collectGrantItems(JSON.parse(json) as unknown))
  }

  private async replaceSnapshot(
    connection: { slug: string; grantSnapshotCiphertext: string | null },
    body: unknown,
  ): Promise<void> {
    const plaintext = JSON.stringify(body)
    try {
      connection.grantSnapshotCiphertext = await this.deps.cipher.encrypt(
        plaintext,
        'noah_es_connection.grant_snapshot',
        connection.slug,
      )
    } catch (err) {
      if (err instanceof PlaintextTooLargeError) {
        throw err
      }
      throw err
    }
  }

  private async summaryFor(connection: {
    grantSnapshotCiphertext: string | null
    slug: string
  }): Promise<NoahEsGrantSummary> {
    if (connection.grantSnapshotCiphertext == null) {
      return { granted: [], denied: [], pending: [] }
    }
    const json = await this.deps.cipher.decrypt(
      connection.grantSnapshotCiphertext,
      'noah_es_connection.grant_snapshot',
      connection.slug,
    )
    return summarize(collectGrantItems(JSON.parse(json) as unknown))
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }
}

function summarize(items: readonly NoahEsGrantItem[]): NoahEsGrantSummary {
  return {
    granted: items.filter((item) => item.status === 'Granted').map((item) => item.name),
    denied: items.filter((item) => item.status === 'Denied').map((item) => item.name),
    pending: items.filter((item) => item.status === 'PendingApproval').map((item) => item.name),
  }
}

function emptyDto(practiceSlug: string): NoahEsConnectionResponse {
  return {
    practiceSlug,
    operatorStatus: emptyNoahEsOperatorStatus(),
    source: null,
    linkIssuedAt: null,
    linkExpiresAt: null,
    tenantId: null,
    claimedTenantId: null,
    apiBaseUrl: null,
    appConnectionId: null,
    portalUrl: null,
    grantSummary: { granted: [], denied: [], pending: [] },
    lastFailure: null,
  }
}

function toDto(
  practiceSlug: string,
  connection: {
    operatorStatus: NoahEsConnectionResponse['operatorStatus']
    tenantId: string | null
    claimedTenantId: string | null
    apiBaseUrl: string | null
    appConnectionId: string | null
    lastFailureCode: NoahEsConnectionResponse['lastFailure']
  },
  request: { source: NoahEsSource; createdAt: Date; tokenExpiresAt: Date } | null,
  grantSummary: NoahEsGrantSummary,
  portalUrl: string | null,
): NoahEsConnectionResponse {
  return {
    practiceSlug,
    operatorStatus: connection.operatorStatus,
    source: request?.source ?? null,
    linkIssuedAt: request?.createdAt.toISOString() ?? null,
    linkExpiresAt: request?.tokenExpiresAt.toISOString() ?? null,
    tenantId: connection.tenantId,
    claimedTenantId: connection.claimedTenantId,
    apiBaseUrl: connection.apiBaseUrl,
    appConnectionId: connection.appConnectionId,
    portalUrl,
    grantSummary,
    lastFailure: connection.lastFailureCode,
  }
}
