import { createHash } from 'node:crypto'
import type {
  NoahEsConnectionResponse,
  NoahEsGrantSummary,
  NoahEsMintResponse,
  NoahEsPublicLandingResponse,
  NoahEsSource,
} from '@quiver/types'
import { isPracticeOrgTypeCode } from '@quiver/types'
import type { FieldPurpose } from '../crypto/EncryptedFieldService'
import { PlaintextTooLargeError } from '../crypto/EncryptedFieldService'
import { allowlistedHttpsUrl } from './allowlist'
import {
  applyNoahEsTransition,
  createNoahEsConnectionShell,
  createNoahEsRequestShell,
  emptyNoahEsOperatorStatus,
  mintBlocked,
  NOAH_ES_NONCE_TTL_MS,
  NOAH_ES_TOKEN_TTL_MS,
} from './applyNoahEsTransition'
import { buildNoahEsAppConnectionRequestBody } from './buildNoahEsAppConnectionRequestBody'
import { collectGrantItems, grantItemsHadGranted, type NoahEsGrantItem } from './grantSnapshot'
import { lookupApprovalToken } from './lookupApprovalToken'
import { NoahEsClientCredentialsRejected, NoahEsUpstreamError } from './NoahEsApiClient'
import type { NoahEsApiClientPort } from './NoahEsApiClient'
import type { NoahEsOidcClientPort } from './NoahEsOidcClient'
import {
  NOAH_ES_MINT_MAX as MINT_MAX,
  NOAH_ES_MINT_WINDOW_MS as MINT_WINDOW,
  type NoahEsStore,
} from './noahEsStore'
import { digestsEqual, hmacSha256, mintUrlSafeToken, tokenMaterial } from './tokenCrypto'

export class NoahEsConflictError extends Error {
  readonly code = 'NOAH_ES_CONFLICT'
  constructor() {
    super('NOAH ES approval link cannot be minted in this status')
    this.name = 'NoahEsConflictError'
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

export class NoahEsMintRateLimitedError extends Error {
  readonly code = 'NOAH_ES_MINT_RATE_LIMIT'
  constructor() {
    super('Too many NOAH ES approval links')
    this.name = 'NoahEsMintRateLimitedError'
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
}

export type NoahEsAuditFn = (event: NoahEsAuditEvent) => Promise<void>

export type NoahEsRuntimeConfig = {
  idpHosts: readonly string[]
  apiHosts: readonly string[]
  portalHosts: readonly string[]
  redirectUri: string
  spaBaseUrl: string
}

export type NoahEsServiceDeps = {
  store: NoahEsStore
  cipher: NoahEsFieldCipher
  oidc: NoahEsOidcClientPort
  api: NoahEsApiClientPort
  pepper: () => Promise<string>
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
    const dto = toDto(org.slug, connection, request, summary)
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

  async mint(
    orgSlug: string,
    actorUserId: number,
    audit: NoahEsAuditFn = noopAudit,
  ): Promise<NoahEsMintResponse> {
    const org = await this.requirePractice(orgSlug)
    const allowed = await this.deps.store.consumeRate(
      `noah-es-mint:${actorUserId}:${org.id}`,
      MINT_MAX,
      MINT_WINDOW,
    )
    if (!allowed) {
      throw new NoahEsMintRateLimitedError()
    }
    const pepper = await this.deps.pepper()
    const now = this.now()
    const minted = mintUrlSafeToken()
    const expiresAt = new Date(now.getTime() + NOAH_ES_TOKEN_TTL_MS)
    const tokenHash = hmacSha256(pepper, minted.bytes)
    const saved = await this.deps.store.transaction(async (tx) => {
      let connection = await tx.findConnectionByOrgId(org.id, true)
      if (connection == null) {
        connection = createNoahEsConnectionShell(org.id)
        connection = await tx.saveConnection(connection)
      }
      if (mintBlocked(connection.operatorStatus)) {
        throw new NoahEsConflictError()
      }
      const live = await tx.listSupersedableRequests(connection.id)
      for (const previous of live) {
        applyNoahEsTransition(connection, previous, { kind: 'supersede', now })
        await tx.saveRequest(previous)
      }
      const request = createNoahEsRequestShell({
        connectionId: connection.id,
        orgId: org.id,
        tokenHash,
        tokenExpiresAt: expiresAt,
      })
      applyNoahEsTransition(connection, request, { kind: 'mint' })
      const storedRequest = await tx.saveRequest(request)
      await tx.saveConnection(connection)
      return storedRequest
    })
    await audit({
      action: 'noah_es.link.mint',
      resourceType: 'noah_es_authorization_request',
      resourceId: saved.id,
      actorUserId,
      actorOrgId: org.id,
      requestSlug: saved.slug,
      outcome: 'minted',
    })
    const base = this.deps.config.spaBaseUrl.replace(/\/$/, '')
    return {
      url: `${base}/noah-es/approve/${minted.raw}`,
      expiresAt: expiresAt.toISOString(),
    }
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
    return toDto(org.slug, connection, latest, summary)
  }

  async landing(
    rawToken: string,
    ip: string,
  ): Promise<{ ok: true; body: NoahEsPublicLandingResponse } | { ok: false }> {
    const pepper = await this.deps.pepper()
    const found = await lookupApprovalToken(
      { pepper, store: this.deps.store, now: this.now(), ip },
      rawToken,
    )
    if (!found.ok) {
      return { ok: false }
    }
    const nonce = mintUrlSafeToken()
    found.request.continueNonceHash = hmacSha256(pepper, nonce.bytes)
    found.request.continueNonceExpiresAt = new Date(this.now().getTime() + NOAH_ES_NONCE_TTL_MS)
    await this.deps.store.saveRequest(found.request)
    return {
      ok: true,
      body: {
        practiceName: found.practice.name,
        continueNonce: nonce.raw,
        alreadyInProgress: found.request.tokenState === 'pending_himsa',
      },
    }
  }

  async continueApproval(
    rawToken: string,
    nonce: string | undefined,
    ip: string,
    audit: NoahEsAuditFn = noopAudit,
  ): Promise<{ ok: true; redirectUrl: string } | { ok: false }> {
    const pepper = await this.deps.pepper()
    const found = await lookupApprovalToken(
      { pepper, store: this.deps.store, now: this.now(), ip, nonce: nonce ?? '' },
      rawToken,
    )
    if (!found.ok) {
      return { ok: false }
    }
    found.request.continueNonceHash = null
    found.request.continueNonceExpiresAt = null
    const now = this.now()
    if (
      found.request.tokenState === 'pending_himsa' &&
      found.connection.appConnectionId != null &&
      found.request.appPortalUrl != null
    ) {
      const portal = allowlistedHttpsUrl(found.request.appPortalUrl, this.deps.config.portalHosts)
      await this.deps.store.saveRequest(found.request)
      if (portal == null) {
        return { ok: false }
      }
      return { ok: true, redirectUrl: portal.toString() }
    }
    applyNoahEsTransition(found.connection, found.request, { kind: 'opened', now })
    const state = mintUrlSafeToken()
    const oidcNonce = mintUrlSafeToken()
    const verifier = mintUrlSafeToken().raw
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    found.request.oidcStateHash = hmacSha256(pepper, state.bytes)
    found.request.oidcStateExpiresAt = new Date(now.getTime() + NOAH_ES_NONCE_TTL_MS)
    if (!found.request.slug) {
      await this.deps.store.saveRequest(found.request)
    }
    found.request.pkceVerifierCiphertext = await this.deps.cipher.encrypt(
      verifier,
      'noah_es_authorization_request.pkce_verifier',
      found.request.slug,
    )
    await this.deps.store.saveRequest(found.request)
    await this.deps.store.saveConnection(found.connection)
    let authorizeUrl: string
    try {
      authorizeUrl = await this.deps.oidc.buildAuthorizeUrl({
        state: state.raw,
        nonce: oidcNonce.raw,
        codeChallenge: challenge,
        redirectUri: this.deps.config.redirectUri,
      })
    } catch {
      return { ok: false }
    }
    const allowed = allowlistedHttpsUrl(authorizeUrl, this.deps.config.idpHosts)
    if (allowed == null) {
      return { ok: false }
    }
    await audit({
      action: 'noah_es.link.open',
      resourceType: 'noah_es_authorization_request',
      resourceId: found.request.id,
      actorUserId: null,
      actorOrgId: found.practice.id,
      requestSlug: found.request.slug,
      outcome: 'opened',
    })
    return { ok: true, redirectUrl: allowed.toString() }
  }

  async oidcCallback(
    code: string | undefined,
    state: string | undefined,
    audit: NoahEsAuditFn = noopAudit,
  ): Promise<{ ok: true; redirectUrl: string } | { ok: false }> {
    const pepper = await this.deps.pepper()
    const stateDigest = hmacSha256(pepper, tokenMaterial(state ?? ''))
    const enabled = await this.deps.store.isEnabled()
    const request = await this.deps.store.findRequestByOidcStateHash(stateDigest)
    const stored = request?.oidcStateHash ?? Buffer.alloc(32, 3)
    if (
      !enabled ||
      request == null ||
      !digestsEqual(stateDigest, stored) ||
      request.oidcStateHash == null
    ) {
      return { ok: false }
    }
    if (
      request.oidcStateExpiresAt == null ||
      request.oidcStateExpiresAt.getTime() <= this.now().getTime()
    ) {
      return { ok: false }
    }
    const connection = await this.deps.store.findConnectionById(request.connectionId)
    if (connection == null || connection.orgId !== request.orgId) {
      return { ok: false }
    }
    if (connection.appConnectionId != null && request.appPortalUrl != null) {
      const portal = allowlistedHttpsUrl(request.appPortalUrl, this.deps.config.portalHosts)
      if (portal == null) {
        return { ok: false }
      }
      await this.auditComplete(audit, request, connection.orgId, 'replayed')
      return { ok: true, redirectUrl: portal.toString() }
    }
    if (code == null || code.length === 0 || request.pkceVerifierCiphertext == null) {
      return { ok: false }
    }
    let verifier: string
    try {
      verifier = await this.deps.cipher.decrypt(
        request.pkceVerifierCiphertext,
        'noah_es_authorization_request.pkce_verifier',
        request.slug,
      )
    } catch {
      return { ok: false }
    }
    let exchanged: { idToken: string; accessToken: string }
    try {
      exchanged = await this.deps.oidc.exchangeCode({
        code,
        codeVerifier: verifier,
        redirectUri: this.deps.config.redirectUri,
      })
    } catch {
      return { ok: false }
    } finally {
      request.pkceVerifierCiphertext = null
      await this.deps.store.saveRequest(request)
    }
    let accessToken: string | null = exchanged.accessToken
    try {
      let verified: { tenantId: string; apiBaseUrl: string }
      try {
        verified = await this.deps.oidc.verifyIdToken(exchanged.idToken)
      } catch {
        return { ok: false }
      }
      const apiUrl = allowlistedHttpsUrl(verified.apiBaseUrl, this.deps.config.apiHosts)
      if (apiUrl == null) {
        return { ok: false }
      }
      connection.tenantId = verified.tenantId
      connection.apiBaseUrl = apiUrl.toString().replace(/\/$/, '')
      await this.deps.store.saveConnection(connection)
      const body = buildNoahEsAppConnectionRequestBody()
      let posted: { appConnectionId: string; appPortalUrl: string }
      try {
        posted = await this.deps.api.appConnectionRequest({
          apiBaseUrl: connection.apiBaseUrl,
          tenantId: connection.tenantId,
          body,
          authorization: { kind: 'client_credentials' },
        })
      } catch (err) {
        if (!(err instanceof NoahEsClientCredentialsRejected) || accessToken == null) {
          return { ok: false }
        }
        const interactive = accessToken
        accessToken = null
        await audit({
          action: 'noah_es.app_connection.interactive_token_used',
          resourceType: 'noah_es_authorization_request',
          resourceId: request.id,
          actorUserId: null,
          actorOrgId: connection.orgId,
          requestSlug: request.slug,
          outcome: 'attempted',
        })
        try {
          posted = await this.deps.api.appConnectionRequest({
            apiBaseUrl: connection.apiBaseUrl,
            tenantId: connection.tenantId,
            body,
            authorization: { kind: 'interactive', accessToken: interactive },
          })
        } catch {
          await audit({
            action: 'noah_es.app_connection.interactive_token_used',
            resourceType: 'noah_es_authorization_request',
            resourceId: request.id,
            actorUserId: null,
            actorOrgId: connection.orgId,
            requestSlug: request.slug,
            outcome: 'rejected',
          })
          return { ok: false }
        }
      }
      const portal = allowlistedHttpsUrl(posted.appPortalUrl, this.deps.config.portalHosts)
      if (portal == null) {
        return { ok: false }
      }
      connection.appConnectionId = posted.appConnectionId
      request.appPortalUrl = portal.toString()
      applyNoahEsTransition(connection, request, { kind: 'pending_himsa', now: this.now() })
      await this.deps.store.saveConnection(connection)
      await this.deps.store.saveRequest(request)
      await this.auditComplete(audit, request, connection.orgId, 'pending_himsa')
      return { ok: true, redirectUrl: portal.toString() }
    } finally {
      accessToken = null
    }
  }

  private async auditComplete(
    audit: NoahEsAuditFn,
    request: { id: number; slug: string },
    orgId: number,
    outcome: string,
  ): Promise<void> {
    await audit({
      action: 'noah_es.link.complete',
      resourceType: 'noah_es_authorization_request',
      resourceId: request.id,
      actorUserId: null,
      actorOrgId: orgId,
      requestSlug: request.slug,
      outcome,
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
    apiBaseUrl: null,
    appConnectionId: null,
    grantSummary: { granted: [], denied: [], pending: [] },
  }
}

function toDto(
  practiceSlug: string,
  connection: {
    operatorStatus: NoahEsConnectionResponse['operatorStatus']
    tenantId: string | null
    apiBaseUrl: string | null
    appConnectionId: string | null
  },
  request: { source: NoahEsSource; createdAt: Date; tokenExpiresAt: Date } | null,
  grantSummary: NoahEsGrantSummary,
): NoahEsConnectionResponse {
  return {
    practiceSlug,
    operatorStatus: connection.operatorStatus,
    source: request?.source ?? null,
    linkIssuedAt: request?.createdAt.toISOString() ?? null,
    linkExpiresAt: request?.tokenExpiresAt.toISOString() ?? null,
    tenantId: connection.tenantId,
    apiBaseUrl: connection.apiBaseUrl,
    appConnectionId: connection.appConnectionId,
    grantSummary,
  }
}
