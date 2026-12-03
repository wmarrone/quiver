import { createHash } from 'node:crypto'
import type {
  NoahEsConnectionResponse,
  NoahEsGrantSummary,
  NoahEsOperatorStatus,
  NoahEsReadProbe,
  NoahEsSource,
  NoahEsTokenState,
} from '@quiver/types'
import { isPracticeOrgTypeCode } from '@quiver/types'
import type { NoahEsAuthorizationRequest } from '../../entities/NoahEsAuthorizationRequest'
import type { NoahEsConnection } from '../../entities/NoahEsConnection'
import type { FieldPurpose } from '../crypto/EncryptedFieldService'
import { PlaintextTooLargeError } from '../crypto/EncryptedFieldService'
import { allowlistedHttpsUrl, allowlistedPortalUrl } from './allowlist'
import { syncNoahEsEventSubscription } from './noahEsSubscription'
import {
  applyNoahEsTransition,
  createNoahEsConnectionShell,
  createNoahEsRequestShell,
  emptyNoahEsOperatorStatus,
} from './applyNoahEsTransition'
import {
  buildNoahEsAppConnectionRequestBody,
  noahEsRequestedGrantNames,
  type NoahEsAppConnectionRequestBody,
} from './buildNoahEsAppConnectionRequestBody'
import {
  collectGrantItems,
  compactGrantSnapshot,
  grantedDataTypeCodes,
  grantItemsFromSnapshot,
  grantItemsHadGranted,
  grantUpdateDecided,
  requestedGrantSettled,
  type NoahEsGrantItem,
} from './grantSnapshot'
import { NoahEsClientCredentialsRejected, NoahEsUpstreamError } from './NoahEsApiClient'
import type { NoahEsApiClientPort } from './NoahEsApiClient'
import { NoahEsClientSecretInvalid } from './NoahEsPlatformSecret'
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

/**
 * X-Idempotent-ID. HIMSA requires at least 30 characters.
 * The same catalog retries as one operation. A catalog change is a new id.
 */
export function noahEsIdempotencyKey(
  connectionSlug: string,
  tenantId: string,
  body: NoahEsAppConnectionRequestBody = buildNoahEsAppConnectionRequestBody(),
): string {
  const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 12)
  return `noah-es-${connectionSlug}-${tenantId}-${hash}`
}

/**
 * A new App Connection after revoke or deny. The stable catalog key is one HIMSA
 * operation, so a trashed connection must not replay it. `generation` is the count
 * of request rows already saved; a failed post does not add a row.
 */
export function noahEsReconnectIdempotencyKey(
  connectionSlug: string,
  tenantId: string,
  generation: number,
  body: NoahEsAppConnectionRequestBody = buildNoahEsAppConnectionRequestBody(),
): string {
  return `${noahEsIdempotencyKey(connectionSlug, tenantId, body)}-r${generation}`
}

export class NoahEsNotConnectedError extends Error {
  readonly code = 'NOAH_ES_NOT_CONNECTED'
  constructor() {
    super('The practice is not connected')
    this.name = 'NoahEsNotConnectedError'
  }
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

export class NoahEsNoTenantError extends Error {
  readonly code = 'NOAH_ES_NO_TENANT'
  constructor() {
    super('NOAH ES tenant is not bound')
    this.name = 'NoahEsNoTenantError'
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
  /** Patient-list result. Present only on `noah_es.connection.read_probe`. */
  list?: NoahEsReadProbe['list']
  /** Chart-read result. Present only on `noah_es.connection.read_probe`. */
  detail?: NoahEsReadProbe['detail']
  /** Automatic trigger name on system-initiated `noah_es.grant.refresh` rows. */
  trigger?: string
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
   * Approval happens in the Noah portal, not here. Quiver cannot tell from HIMSA's
   * response whether the tenant belongs to this practice (ADR-0014).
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
    const body = buildNoahEsAppConnectionRequestBody()
    const idempotencyKey = await this.ensureIdempotencyKey(request, connection.slug, tenantId, body)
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
    let posted: { appConnectionId: string; appPortalUrl: string }
    try {
      posted = await this.deps.api.appConnectionRequest({
        apiBaseUrl: this.deps.config.apiBaseUrl,
        tenantId,
        body,
        idempotencyKey,
      })
    } catch (err) {
      if (err instanceof NoahEsClientSecretInvalid) {
        await this.releaseClaim(connection, tenantId)
        await this.auditSubmit(audit, {
          orgId: org.id,
          actorUserId,
          resourceId: connection.id,
          requestSlug: request.slug,
          outcome: 'client_secret_invalid',
          tenantId,
        })
        throw err
      }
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

  /**
   * Re-post the current catalog for a tenant HIMSA already accepted.
   * A connected practice keeps its grant. A revoked or denied practice starts
   * approval again and drops the snapshot only after HIMSA accepts the post.
   */
  async update(
    orgSlug: string,
    actorUserId: number,
    audit: NoahEsAuditFn = noopAudit,
  ): Promise<NoahEsConnectionResponse> {
    const org = await this.requirePractice(orgSlug)
    const connection = await this.deps.store.findConnectionByOrgId(org.id)
    if (connection?.tenantId == null || connection.apiBaseUrl == null) {
      throw new NoahEsNoTenantError()
    }
    const tenantId = connection.tenantId
    const previous = await this.deps.store.findLatestRequest(connection.id)
    const requestSlug = previous?.slug ?? connection.slug
    const submitAllowed = await this.deps.store.consumeRate(
      `noah-es-submit:${actorUserId}:${org.id}`,
      NOAH_ES_SUBMIT_MAX,
      NOAH_ES_SUBMIT_WINDOW_MS,
    )
    if (!submitAllowed) {
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: connection.id,
        requestSlug,
        outcome: 'rate_limited',
        tenantId,
      })
      throw new NoahEsSubmitRateLimitedError()
    }
    const postAllowed = await this.deps.store.consumeRate(
      'noah-es-app-connection',
      NOAH_ES_APP_CONNECTION_MAX,
      NOAH_ES_APP_CONNECTION_WINDOW_MS,
    )
    if (!postAllowed) {
      console.error('[noah-es] app-connection ceiling')
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: connection.id,
        requestSlug,
        outcome: 'rate_limited',
        tenantId,
      })
      throw new NoahEsSubmitRateLimitedError()
    }
    const apiUrl = allowlistedHttpsUrl(connection.apiBaseUrl, this.deps.config.apiHosts)
    if (apiUrl == null || this.deps.config.apiBaseUrl.length === 0) {
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: connection.id,
        requestSlug,
        outcome: 'upstream_failed',
        tenantId,
      })
      throw new NoahEsSubmitIncompleteError(tenantId)
    }
    const body = buildNoahEsAppConnectionRequestBody()
    const reconnecting =
      connection.operatorStatus === 'revoked' || connection.operatorStatus === 'denied'
    const idempotencyKey = reconnecting
      ? noahEsReconnectIdempotencyKey(
          connection.slug,
          tenantId,
          await this.deps.store.countRequests(connection.id),
          body,
        )
      : noahEsIdempotencyKey(connection.slug, tenantId, body)
    const now = this.now()
    let posted: { appConnectionId: string; appPortalUrl: string }
    try {
      posted = await this.deps.api.appConnectionRequest({
        apiBaseUrl: apiUrl.toString().replace(/\/$/, ''),
        tenantId,
        body,
        idempotencyKey,
      })
    } catch (err) {
      if (err instanceof NoahEsClientSecretInvalid) {
        await this.auditSubmit(audit, {
          orgId: org.id,
          actorUserId,
          resourceId: connection.id,
          requestSlug,
          outcome: 'client_secret_invalid',
          tenantId,
        })
        throw err
      }
      if (err instanceof NoahEsClientCredentialsRejected) {
        await this.auditSubmit(audit, {
          orgId: org.id,
          actorUserId,
          resourceId: connection.id,
          requestSlug,
          outcome: 'system_token_rejected',
          tenantId,
        })
        throw new NoahEsSystemTokenRejectedError()
      }
      if (err instanceof NoahEsUpstreamError && (err.status === 400 || err.status === 404)) {
        await this.auditSubmit(audit, {
          orgId: org.id,
          actorUserId,
          resourceId: connection.id,
          requestSlug,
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
          requestSlug,
          outcome: 'upstream_failed',
          tenantId,
        })
        throw new NoahEsUpstreamError()
      }
      throw err
    }
    const portal = allowlistedPortalUrl(posted.appPortalUrl, this.deps.config.portalHosts)
    if (portal == null) {
      await this.auditSubmit(audit, {
        orgId: org.id,
        actorUserId,
        resourceId: connection.id,
        requestSlug,
        outcome: 'himsa_rejected',
        tenantId,
      })
      throw new NoahEsHimsaRejectedError()
    }
    if (previous != null) {
      applyNoahEsTransition(connection, previous, { kind: 'supersede', now })
      await this.deps.store.saveRequest(previous)
    }
    const request = createNoahEsRequestShell({
      connectionId: connection.id,
      orgId: connection.orgId,
    })
    request.idempotencyKey = idempotencyKey
    request.appPortalUrl = portal.toString()
    applyNoahEsTransition(connection, request, {
      kind: reconnecting ? 'reconnect_posted' : 'update_posted',
      now,
    })
    connection.appConnectionId = posted.appConnectionId
    connection.lastFailureCode = null
    await this.deps.store.saveRequest(request)
    await this.deps.store.saveConnection(connection)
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
    await this.persistGrantRead(connection, request, result)
    const latest = request ?? (await this.deps.store.findLatestRequest(connection.id))
    const connected =
      connection.operatorStatus === 'connected_full' ||
      connection.operatorStatus === 'connected_partial'
    if (connected) {
      const probe = await this.readProbe(apiUrl.toString().replace(/\/$/, ''), connection.tenantId)
      connection.readProbeJson = probe
      await this.deps.store.saveConnection(connection)
      await audit({
        action: 'noah_es.connection.read_probe',
        resourceType: 'noah_es_connection',
        resourceId: connection.id,
        actorUserId: null,
        actorOrgId: org.id,
        requestSlug: latest?.slug ?? connection.slug,
        outcome: probe.list,
        list: probe.list,
        detail: probe.detail,
      })
    } else if (connection.readProbeJson != null) {
      connection.readProbeJson = null
      await this.deps.store.saveConnection(connection)
    }
    if (!connected) {
      await this.deps.store.ignorePendingEvents?.(
        connection.id,
        'practice_not_connected',
        this.now(),
      )
    }
    await syncNoahEsEventSubscription({
      connection,
      apiBaseUrl: apiUrl.toString().replace(/\/$/, ''),
      store: this.deps.store,
      cipher: this.deps.cipher,
      api: this.deps.api,
    })
    const summary = await this.summaryFor(connection)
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

  /**
   * Saved status only. Harvest calls this before taking the org lease.
   * The HIMSA re-read happens after the run row exists.
   */
  async assertHarvestAllowed(orgSlug: string): Promise<{ orgId: number }> {
    const org = await this.requirePractice(orgSlug)
    const connection = await this.deps.store.findConnectionByOrgId(org.id)
    const connected =
      connection?.operatorStatus === 'connected_full' ||
      connection?.operatorStatus === 'connected_partial'
    if (
      connection == null ||
      !connected ||
      connection.tenantId == null ||
      connection.apiBaseUrl == null
    ) {
      throw new NoahEsNotConnectedError()
    }
    return { orgId: org.id }
  }

  /**
   * Current saved grant without calling HIMSA. Used by the event drain to check
   * connected status and granted data types at fetch/write time.
   */
  async readSavedGrant(orgSlug: string): Promise<{
    connected: boolean
    operatorStatus: NoahEsOperatorStatus
    grantedDataTypeCodes: number[]
  }> {
    const org = await this.deps.store.findOrgBySlug(orgSlug)
    if (org == null || !isPracticeOrgTypeCode(org.type)) {
      return {
        connected: false,
        operatorStatus: emptyNoahEsOperatorStatus(),
        grantedDataTypeCodes: [],
      }
    }
    const connection = await this.deps.store.findConnectionByOrgId(org.id)
    if (connection == null) {
      return {
        connected: false,
        operatorStatus: emptyNoahEsOperatorStatus(),
        grantedDataTypeCodes: [],
      }
    }
    const connected =
      connection.operatorStatus === 'connected_full' ||
      connection.operatorStatus === 'connected_partial'
    const items = connected ? await this.snapshotItems(connection) : []
    return {
      connected,
      operatorStatus: connection.operatorStatus,
      grantedDataTypeCodes: grantedDataTypeCodes(items),
    }
  }

  /**
   * Re-read the grant without the patient-list connection check.
   * A credentials rejection stays `NoahEsClientCredentialsRejected`.
   */
  async readGrantForHarvest(
    orgSlug: string,
    audit: NoahEsAuditFn = noopAudit,
    options?: { trigger?: string },
  ): Promise<{
    orgId: number
    apiBaseUrl: string
    tenantId: string
    connected: boolean
    operatorStatus: NoahEsOperatorStatus
    grantedDataTypeCodes: number[]
  }> {
    const org = await this.requirePractice(orgSlug)
    const connection = await this.deps.store.findConnectionByOrgId(org.id)
    if (connection == null || connection.tenantId == null || connection.apiBaseUrl == null) {
      throw new NoahEsNotConnectedError()
    }
    const apiUrl = allowlistedHttpsUrl(connection.apiBaseUrl, this.deps.config.apiHosts)
    if (apiUrl == null) {
      throw new NoahEsUpstreamError()
    }
    const request = await this.deps.store.findLatestRequest(connection.id)
    const result = await this.deps.api.getCurrentDataAccess({
      apiBaseUrl: apiUrl.toString().replace(/\/$/, ''),
      tenantId: connection.tenantId,
    })
    const priorStatus = connection.operatorStatus
    await this.persistGrantRead(connection, request, result)
    const connected =
      connection.operatorStatus === 'connected_full' ||
      connection.operatorStatus === 'connected_partial'
    if (!connected && connection.readProbeJson != null) {
      connection.readProbeJson = null
      await this.deps.store.saveConnection(connection)
    }
    if (!connected) {
      await this.deps.store.ignorePendingEvents?.(
        connection.id,
        'practice_not_connected',
        this.now(),
      )
    }
    if (connection.operatorStatus !== priorStatus) {
      const latest = request ?? (await this.deps.store.findLatestRequest(connection.id))
      await audit({
        action: 'noah_es.grant.refresh',
        resourceType: 'noah_es_connection',
        resourceId: connection.id,
        actorUserId: null,
        actorOrgId: org.id,
        requestSlug: latest?.slug ?? connection.slug,
        outcome: connection.operatorStatus,
        ...(options?.trigger != null ? { trigger: options.trigger } : {}),
      })
    }
    const items = await this.snapshotItems(connection)
    return {
      orgId: org.id,
      apiBaseUrl: apiUrl.toString().replace(/\/$/, ''),
      tenantId: connection.tenantId,
      connected,
      operatorStatus: connection.operatorStatus,
      grantedDataTypeCodes: grantedDataTypeCodes(items),
    }
  }

  /** Apply a GetCurrentDataAccess result. Does not run the patient-list probe. */
  private async persistGrantRead(
    connection: NoahEsConnection,
    request: NoahEsAuthorizationRequest | null,
    result: Awaited<ReturnType<NoahEsApiClientPort['getCurrentDataAccess']>>,
  ): Promise<void> {
    const now = this.now()
    const priorItems = await this.snapshotItems(connection)
    const prior = grantItemsHadGranted(priorItems)
    const updateAwaitingGrant =
      request?.tokenState === 'pending_himsa' && connection.grantSnapshotCiphertext != null
    if (result.status === 404 && updateAwaitingGrant) {
      // A wider request can 404 before HIMSA publishes it. Keep the saved grant.
    } else if (result.status === 404) {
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
        const keepUpdatePending =
          updateAwaitingGrant &&
          !grantUpdateDecided(priorItems, items) &&
          !requestedGrantSettled(items)
        await this.replaceSnapshot(connection, result.body)
        applyNoahEsTransition(connection, request, {
          kind: 'grant',
          items,
          priorHadGranted: prior,
          now,
          keepUpdatePending,
        })
        connection.grantSnapshotFetchedAt = now
        await this.deps.store.saveConnection(connection)
        if (request != null) {
          await this.deps.store.saveRequest(request)
        }
      }
    }
  }

  /** Patient list, then the first chart. Failures stay on the probe and do not change status. */
  private async readProbe(apiBaseUrl: string, tenantId: string): Promise<NoahEsReadProbe> {
    const checkedAt = this.now().toISOString()
    let listed: Awaited<ReturnType<NoahEsApiClientPort['listPatients']>>
    try {
      listed = await this.deps.api.listPatients({ apiBaseUrl, tenantId })
    } catch {
      return { checkedAt, list: 'failed', detail: 'skipped' }
    }
    if (listed.kind === 'failed' || listed.kind === 'unrecognized') {
      return { checkedAt, list: 'failed', detail: 'skipped' }
    }
    if (listed.kind === 'empty') {
      return { checkedAt, list: 'empty', detail: 'skipped' }
    }
    if (listed.kind === 'unreadable') {
      return { checkedAt, list: 'ok', detail: 'failed' }
    }
    try {
      const opened = await this.deps.api.openPatient({
        apiBaseUrl,
        tenantId,
        patientId: listed.patientId,
      })
      return { checkedAt, list: 'ok', detail: opened ? 'ok' : 'failed' }
    } catch {
      return { checkedAt, list: 'ok', detail: 'failed' }
    }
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
    if (latest != null && (latest.tokenState == null || latest.tokenState === 'pending_himsa')) {
      return latest
    }
    const request = createNoahEsRequestShell({
      connectionId: connection.id,
      orgId: connection.orgId,
    })
    return this.deps.store.saveRequest(request)
  }

  private async ensureIdempotencyKey(
    request: NoahEsAuthorizationRequest,
    connectionSlug: string,
    tenantId: string,
    body: NoahEsAppConnectionRequestBody,
  ): Promise<string> {
    const derived = noahEsIdempotencyKey(connectionSlug, tenantId, body)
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

  private async snapshotItems(connection: {
    grantSnapshotCiphertext: string | null
    slug: string
  }): Promise<NoahEsGrantItem[]> {
    if (connection.grantSnapshotCiphertext == null) {
      return []
    }
    const json = await this.deps.cipher.decrypt(
      connection.grantSnapshotCiphertext,
      'noah_es_connection.grant_snapshot',
      connection.slug,
    )
    return grantItemsFromSnapshot(JSON.parse(json) as unknown)
  }

  private async replaceSnapshot(
    connection: { slug: string; grantSnapshotCiphertext: string | null },
    body: unknown,
  ): Promise<void> {
    const plaintext = compactGrantSnapshot(collectGrantItems(body))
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
      return { granted: [], denied: [], pending: [], missing: [] }
    }
    const json = await this.deps.cipher.decrypt(
      connection.grantSnapshotCiphertext,
      'noah_es_connection.grant_snapshot',
      connection.slug,
    )
    return summarize(grantItemsFromSnapshot(JSON.parse(json) as unknown))
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }
}

function summarize(items: readonly NoahEsGrantItem[]): NoahEsGrantSummary {
  const granted = items.filter((item) => item.status === 'Granted').map((item) => item.name)
  const denied = items.filter((item) => item.status === 'Denied').map((item) => item.name)
  const pending = items.filter((item) => item.status === 'PendingApproval').map((item) => item.name)
  const seen = new Set([...granted, ...denied, ...pending])
  const missing = [...noahEsRequestedGrantNames()].filter((name) => !seen.has(name))
  return { granted, denied, pending, missing }
}

function emptyDto(practiceSlug: string): NoahEsConnectionResponse {
  return {
    practiceSlug,
    operatorStatus: emptyNoahEsOperatorStatus(),
    source: null,
    tenantId: null,
    claimedTenantId: null,
    apiBaseUrl: null,
    appConnectionId: null,
    portalUrl: null,
    grantSummary: { granted: [], denied: [], pending: [], missing: [] },
    lastFailure: null,
    readProbe: null,
    grantUpdatePending: false,
    latestHarvest: null,
    eventIngest: {
      subscriptionState: 'not_registered',
      lastEventReceivedAt: null,
      pendingCount: 0,
      oldestPendingAgeSeconds: null,
    },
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
    readProbeJson: unknown
    grantSnapshotCiphertext: string | null
    eventSubscriptionState?: 'active' | 'not_registered' | 'failed' | 'missing' | null
    lastEventReceivedAt?: Date | null
  },
  request: {
    source: NoahEsSource
    tokenState: NoahEsTokenState | null
  } | null,
  grantSummary: NoahEsGrantSummary,
  portalUrl: string | null,
): NoahEsConnectionResponse {
  return {
    practiceSlug,
    operatorStatus: connection.operatorStatus,
    source: request?.source ?? null,
    tenantId: connection.tenantId,
    claimedTenantId: connection.claimedTenantId,
    apiBaseUrl: connection.apiBaseUrl,
    appConnectionId: connection.appConnectionId,
    portalUrl,
    grantSummary,
    lastFailure: connection.lastFailureCode,
    readProbe: storedReadProbe(connection.readProbeJson),
    grantUpdatePending:
      request?.tokenState === 'pending_himsa' && connection.grantSnapshotCiphertext != null,
    latestHarvest: null,
    eventIngest: {
      subscriptionState: connection.eventSubscriptionState ?? 'not_registered',
      lastEventReceivedAt: connection.lastEventReceivedAt?.toISOString() ?? null,
      pendingCount: 0,
      oldestPendingAgeSeconds: null,
    },
  }
}

function storedReadProbe(value: unknown): NoahEsReadProbe | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const record = value as Record<string, unknown>
  if (typeof record.checkedAt !== 'string' || record.checkedAt.length === 0) {
    return null
  }
  if (record.list !== 'ok' && record.list !== 'empty' && record.list !== 'failed') {
    return null
  }
  if (record.detail !== 'ok' && record.detail !== 'skipped' && record.detail !== 'failed') {
    return null
  }
  return { checkedAt: record.checkedAt, list: record.list, detail: record.detail }
}
