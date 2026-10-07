import { generateSlug } from '@quiver/types'
import type { FieldPurpose } from '../crypto/EncryptedFieldService'
import {
  ASSISTANT_OPAQUE_ABSOLUTE_MS,
  ASSISTANT_OPAQUE_IDLE_MS,
  decodeGrantSecret,
  encodeGrantSecret,
  randomToken,
  sha256Hex,
} from './assistantCrypto'
import type { AssistantGrantRow, AssistantUnitOfWork, GrantStore } from './assistantStore'

export const GRANT_REFRESH_PURPOSE =
  'assistant_oauth_grant.cognito_refresh' as const satisfies FieldPurpose

export type AssistantAuditEvent = {
  action: 'assistant.connect' | 'assistant.disconnect'
  resourceId: number
  actorUserId: number
  actorOrgId: number
  details: Record<string, unknown>
}

export type AssistantCipher = {
  encrypt(purpose: FieldPurpose, subject: string, plaintext: string): Promise<string>
  decrypt(purpose: FieldPurpose, subject: string, ciphertext: string): Promise<string>
}

export type GrantInstallInput = {
  userId: number
  actorOrgId: number
  oauthClientId: string
  cognitoUsername: string
  cognitoRefresh: string
  cognitoOriginJti: string | null
  /** Connector Approve issues an opaque refresh. Settings Approve does not. */
  issueOpaque: boolean
}

export type GrantInstallResult = {
  grant: AssistantGrantRow
  opaqueRefresh: string | null
  replaced: boolean
}

export type RotateResult =
  | { ok: true; opaqueRefresh: string; grant: AssistantGrantRow }
  | { ok: false; error: 'invalid_grant'; revoked: boolean }

export type PresentedTokenResult =
  | { kind: 'unknown' }
  | { kind: 'active'; grant: AssistantGrantRow }
  | { kind: 'previous'; grant: AssistantGrantRow }
  | { kind: 'revoked'; grant: AssistantGrantRow }

function subject(slug: string): string {
  return `assistant_oauth_grant:${slug}`
}

function idleExpiry(now: Date, absolute: Date): Date {
  const idle = new Date(now.getTime() + ASSISTANT_OPAQUE_IDLE_MS)
  return idle.getTime() < absolute.getTime() ? idle : absolute
}

function opaqueExpired(row: AssistantGrantRow, now: Date): boolean {
  if (row.connectorRefreshExpiresAt == null || row.connectorRefreshIdleExpiresAt == null)
    return true
  return row.connectorRefreshExpiresAt <= now || row.connectorRefreshIdleExpiresAt <= now
}

export class AssistantGrantService {
  constructor(
    private readonly uow: AssistantUnitOfWork,
    private readonly cipher: AssistantCipher,
    private readonly revokeCognito: (refreshToken: string) => Promise<void>,
    private readonly audit: (event: AssistantAuditEvent) => Promise<void>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async findForUser(userId: number, oauthClientId: string): Promise<AssistantGrantRow | null> {
    return this.uow.grants.findByUserClient(userId, oauthClientId)
  }

  /**
   * Plaintext Cognito refresh on an active or revoked grant, for a revoke that must
   * finish before the row is overwritten. Null when there is nothing to revoke.
   */
  async peekCognitoRefresh(userId: number, oauthClientId: string): Promise<string | null> {
    const row = await this.uow.grants.findByUserClient(userId, oauthClientId)
    if (row?.cognitoRefreshCiphertext == null) return null
    const plain = await this.cipher.decrypt(
      GRANT_REFRESH_PURPOSE,
      subject(row.slug),
      row.cognitoRefreshCiphertext,
    )
    return decodeGrantSecret(plain).cognitoRefresh
  }

  async installOn(store: GrantStore, input: GrantInstallInput): Promise<GrantInstallResult> {
    const now = this.now()
    const existing = await store.findByUserClient(input.userId, input.oauthClientId)
    const slug = existing?.slug ?? generateSlug()
    const opaque = input.issueOpaque ? randomToken() : null
    const ciphertext = await this.cipher.encrypt(
      GRANT_REFRESH_PURPOSE,
      subject(slug),
      encodeGrantSecret({ cognitoRefresh: input.cognitoRefresh, connectorRefresh: opaque }),
    )
    const absolute = opaque == null ? null : new Date(now.getTime() + ASSISTANT_OPAQUE_ABSOLUTE_MS)
    const idle = absolute == null ? null : idleExpiry(now, absolute)
    const replaced = existing?.status === 'active'
    const base: Omit<AssistantGrantRow, 'id'> = {
      slug,
      userId: input.userId,
      oauthClientId: input.oauthClientId,
      cognitoUsername: input.cognitoUsername,
      status: 'active',
      generation: existing == null ? 1 : existing.generation + 1,
      cognitoOriginJti: input.cognitoOriginJti,
      cognitoRefreshCiphertext: ciphertext,
      connectorRefreshHash: opaque == null ? null : sha256Hex(opaque),
      previousConnectorRefreshHash:
        existing?.connectorRefreshHash != null ? existing.connectorRefreshHash : null,
      refreshGeneration: 0,
      connectorRefreshExpiresAt: absolute,
      connectorRefreshIdleExpiresAt: idle,
      connectedAt: now,
      revokedAt: null,
    }
    const grant =
      existing == null
        ? await store.insert(base)
        : await (async () => {
            const next: AssistantGrantRow = { ...base, id: existing.id }
            await store.replace(next)
            return next
          })()
    await this.audit({
      action: 'assistant.connect',
      resourceId: grant.id,
      actorUserId: input.userId,
      actorOrgId: input.actorOrgId,
      details: {
        authMethod: 'oauth_bearer_assistant',
        oauthClientId: input.oauthClientId,
        grantSlug: grant.slug,
        ...(replaced ? { replaced: true } : {}),
      },
    })
    return { grant, opaqueRefresh: opaque, replaced }
  }

  async rotate(presented: string, actorOrgId: number): Promise<RotateResult> {
    const hash = sha256Hex(presented)
    const current = await this.uow.grants.findByConnectorHash(hash)
    if (current != null && current.status === 'active') {
      const now = this.now()
      if (opaqueExpired(current, now) || current.connectorRefreshExpiresAt == null) {
        return { ok: false, error: 'invalid_grant', revoked: false }
      }
      const opaque = randomToken()
      const won = await this.uow.grants.compareAndSwapRefresh({
        id: current.id,
        expectedHash: hash,
        newHash: sha256Hex(opaque),
        idleExpiresAt: idleExpiry(now, current.connectorRefreshExpiresAt),
      })
      if (won) {
        const grant = await this.uow.grants.findById(current.id)
        if (grant == null) return { ok: false, error: 'invalid_grant', revoked: false }
        return { ok: true, opaqueRefresh: opaque, grant }
      }
    }
    const previous = await this.uow.grants.findByPreviousHash(hash)
    if (previous != null && previous.status === 'active') {
      await this.revokeRow(previous, actorOrgId, 'refresh_reuse')
      return { ok: false, error: 'invalid_grant', revoked: true }
    }
    if (current != null && current.status === 'revoked') {
      await this.retryCognito(current)
      return { ok: false, error: 'invalid_grant', revoked: false }
    }
    return { ok: false, error: 'invalid_grant', revoked: false }
  }

  async classifyPresented(token: string): Promise<PresentedTokenResult> {
    const hash = sha256Hex(token)
    const current = await this.uow.grants.findByConnectorHash(hash)
    if (current != null) {
      return { kind: current.status === 'active' ? 'active' : 'revoked', grant: current }
    }
    const previous = await this.uow.grants.findByPreviousHash(hash)
    if (previous != null && previous.status === 'active')
      return { kind: 'previous', grant: previous }
    return { kind: 'unknown' }
  }

  async revokeRow(
    row: AssistantGrantRow,
    actorOrgId: number,
    reason: 'disconnect' | 'refresh_reuse' | 'code_replay' | 'connector_revoke',
  ): Promise<'ok' | 'failed' | 'none'> {
    const now = this.now()
    const revoked = await this.uow.grants.revokeActive(row.id, now)
    const target = revoked ?? row
    const cognito = await this.retryCognito(target)
    if (revoked == null) return cognito
    await this.audit({
      action: 'assistant.disconnect',
      resourceId: target.id,
      actorUserId: target.userId,
      actorOrgId,
      details: {
        authMethod: 'oauth_bearer_assistant',
        oauthClientId: target.oauthClientId,
        grantSlug: target.slug,
        ...(cognito === 'none' ? {} : { cognitoRevoke: cognito }),
        ...(reason === 'disconnect' || reason === 'connector_revoke' ? {} : { reason }),
      },
    })
    return cognito
  }

  /** Revoke by the user who owns the grant. Already-revoked retries Cognito and writes no second row. */
  async disconnect(userId: number, oauthClientId: string, actorOrgId: number): Promise<void> {
    const row = await this.uow.grants.findByUserClient(userId, oauthClientId)
    if (row == null) return
    if (row.status === 'revoked') {
      await this.retryCognito(row)
      return
    }
    await this.revokeRow(row, actorOrgId, 'disconnect')
  }

  /**
   * Pull the opaque refresh out of the grant envelope after a code is consumed.
   * Returns null when this grant was not waiting on a code.
   */
  async takeConnectorRefresh(userId: number, oauthClientId: string): Promise<string | null> {
    const row = await this.uow.grants.findByUserClient(userId, oauthClientId)
    if (row?.cognitoRefreshCiphertext == null) return null
    const plain = decodeGrantSecret(
      await this.cipher.decrypt(
        GRANT_REFRESH_PURPOSE,
        subject(row.slug),
        row.cognitoRefreshCiphertext,
      ),
    )
    if (plain.connectorRefresh == null) return null
    if (row.connectorRefreshHash !== sha256Hex(plain.connectorRefresh)) return null
    const next = await this.cipher.encrypt(
      GRANT_REFRESH_PURPOSE,
      subject(row.slug),
      encodeGrantSecret({ cognitoRefresh: plain.cognitoRefresh, connectorRefresh: null }),
    )
    await this.uow.grants.setCiphertext(row.id, next)
    return plain.connectorRefresh
  }

  async readCognitoRefresh(row: AssistantGrantRow): Promise<string | null> {
    if (row.cognitoRefreshCiphertext == null) return null
    const plain = await this.cipher.decrypt(
      GRANT_REFRESH_PURPOSE,
      subject(row.slug),
      row.cognitoRefreshCiphertext,
    )
    return decodeGrantSecret(plain).cognitoRefresh
  }

  /** Replace ciphertext when Cognito rotates the refresh token. Keeps a pending connector refresh. */
  async noteRotatedCognitoRefresh(row: AssistantGrantRow, cognitoRefresh: string): Promise<void> {
    const current =
      row.cognitoRefreshCiphertext == null
        ? { cognitoRefresh, connectorRefresh: null }
        : decodeGrantSecret(
            await this.cipher.decrypt(
              GRANT_REFRESH_PURPOSE,
              subject(row.slug),
              row.cognitoRefreshCiphertext,
            ),
          )
    if (current.cognitoRefresh === cognitoRefresh) return
    const next = await this.cipher.encrypt(
      GRANT_REFRESH_PURPOSE,
      subject(row.slug),
      encodeGrantSecret({ cognitoRefresh, connectorRefresh: current.connectorRefresh }),
    )
    await this.uow.grants.setCiphertext(row.id, next)
  }

  private async retryCognito(row: AssistantGrantRow): Promise<'ok' | 'failed' | 'none'> {
    if (row.cognitoRefreshCiphertext == null) return 'none'
    try {
      const refresh = await this.readCognitoRefresh(row)
      if (refresh == null || refresh.length === 0) return 'none'
      await this.revokeCognito(refresh)
      await this.uow.grants.setCiphertext(row.id, null)
      return 'ok'
    } catch {
      console.info(
        JSON.stringify({ event: 'assistant_cognito_revoke_pending', grantSlug: row.slug }),
      )
      return 'failed'
    }
  }
}

export function accessTokenBinding(
  grant: AssistantGrantRow,
  token: { originJti: string | null; iat: number | null },
): 'ok' | 'grant_revoked' | 'stale_token' {
  if (grant.status !== 'active') return 'grant_revoked'
  if (token.originJti != null) {
    return token.originJti === grant.cognitoOriginJti ? 'ok' : 'stale_token'
  }
  if (token.iat == null) return 'stale_token'
  const issuedMs = token.iat * 1000
  return issuedMs + 5000 >= grant.connectedAt.getTime() ? 'ok' : 'stale_token'
}
