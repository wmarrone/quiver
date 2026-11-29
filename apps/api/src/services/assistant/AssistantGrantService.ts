import { generateSlug, type AssistantConnectorKind } from '@quiver/types'
import { CognitoRevokeError } from '../auth/tokenExchange'
import {
  CiphertextCorruptError,
  FieldDecryptFailedError,
  type FieldPurpose,
} from '../crypto/EncryptedFieldService'
import {
  ASSISTANT_OPAQUE_ABSOLUTE_MS,
  ASSISTANT_OPAQUE_IDLE_MS,
  randomToken,
  sha256Hex,
} from './assistantCrypto'
import type {
  AssistantGrantRow,
  AssistantScopeLevel,
  AssistantUnitOfWork,
  GrantStore,
} from './assistantStore'

export const GRANT_REFRESH_PURPOSE =
  'assistant_oauth_grant.cognito_refresh' as const satisfies FieldPurpose

export type AssistantAuditEvent = {
  action: 'assistant.connect' | 'assistant.disconnect' | 'assistant.scope_change'
  resourceId: number
  actorUserId: number
  actorOrgId: number
  details: Record<string, unknown>
}

export type AssistantAuditWriter = {
  record(event: AssistantAuditEvent): Promise<void>
}

export const silentAssistantAudit: AssistantAuditWriter = {
  async record() {
    return undefined
  },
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
  /** Omitted installs stay read. Consent passes the level it computed. */
  scopeLevel?: AssistantScopeLevel
  /** Closed connector kind enum (`claude` | `grok_bot` | `other` | null). */
  connectorKind?: AssistantConnectorKind | null
}

export type GrantInstallResult = {
  grant: AssistantGrantRow
  replaced: boolean
  /** Null when this install created the row. */
  previousScopeLevel: AssistantScopeLevel | null
}

export type RotateResult =
  | { ok: true; opaqueRefresh: string; accessToken: string; grant: AssistantGrantRow }
  | { ok: false; error: 'invalid_grant'; revoked: boolean }

export type PresentedTokenResult =
  | { kind: 'unknown' }
  | { kind: 'active'; grant: AssistantGrantRow }
  | { kind: 'previous'; grant: AssistantGrantRow }
  | { kind: 'revoked'; grant: AssistantGrantRow }

/** The previous refresh could not be revoked yet. The live grant row is unchanged. */
export class PreviousGrantRevokeError extends Error {
  override readonly name = 'PreviousGrantRevokeError'
}

/**
 * `unreadable`: the stored refresh can never be decrypted (corrupt, or sealed under
 * another key or context), so no retry could revoke it. Cognito expires it on its own.
 */
export type PreviousRevokeOutcome = 'ok' | 'none' | 'unreadable'

const PERMANENT_KMS_DECRYPT_ERRORS = new Set([
  'InvalidCiphertextException',
  'IncorrectKeyException',
])

function permanentlyUnreadable(err: unknown): boolean {
  if (err instanceof CiphertextCorruptError) return true
  return (
    err instanceof FieldDecryptFailedError &&
    err.cause instanceof Error &&
    PERMANENT_KMS_DECRYPT_ERRORS.has(err.cause.name)
  )
}

function revokeFailureFields(err: unknown): { status?: number; code?: string | null } {
  return err instanceof CognitoRevokeError ? { status: err.status, code: err.code } : {}
}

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
    return plain
  }

  /**
   * Revoke the Cognito refresh on the current grant, active or revoked, before a
   * replacement overwrites the only copy. Throws {@link PreviousGrantRevokeError} when
   * the revoke or a retryable decrypt fails, and does not change the row. Cognito
   * returns success for a refresh that is already dead, so a failure here means the
   * token may still be live. Only a refresh that can never be decrypted is skipped.
   *
   * The call stays outside the install transaction so a database transaction is not
   * held open across Cognito. If install then fails, the old row keeps a refresh
   * Cognito has already revoked; the next reconnect revokes it again harmlessly. This
   * method does not clear ciphertext, so it cannot wipe a newer grant.
   */
  async revokePreviousCognito(
    userId: number,
    oauthClientId: string,
  ): Promise<PreviousRevokeOutcome> {
    const row = await this.uow.grants.findByUserClient(userId, oauthClientId)
    if (row?.cognitoRefreshCiphertext == null) return 'none'
    let refresh: string | null
    try {
      refresh = await this.readCognitoRefresh(row)
    } catch (err) {
      if (permanentlyUnreadable(err)) {
        console.warn(
          JSON.stringify({ event: 'assistant_cognito_refresh_unreadable', grantSlug: row.slug }),
        )
        return 'unreadable'
      }
      throw new PreviousGrantRevokeError('previous assistant refresh could not be decrypted')
    }
    if (refresh == null || refresh.length === 0) return 'none'
    try {
      await this.revokeCognito(refresh)
    } catch (err) {
      console.warn(
        JSON.stringify({
          event: 'assistant_cognito_revoke_failed',
          grantSlug: row.slug,
          ...revokeFailureFields(err),
        }),
      )
      throw new PreviousGrantRevokeError('previous assistant refresh could not be revoked')
    }
    return 'ok'
  }

  async installOn(store: GrantStore, input: GrantInstallInput): Promise<GrantInstallResult> {
    const now = this.now()
    const existing = await store.findByUserClient(input.userId, input.oauthClientId)
    const slug = existing?.slug ?? generateSlug()
    const ciphertext = await this.cipher.encrypt(
      GRANT_REFRESH_PURPOSE,
      subject(slug),
      input.cognitoRefresh,
    )
    const replaced = existing?.status === 'active'
    const base: Omit<AssistantGrantRow, 'id'> = {
      slug,
      userId: input.userId,
      oauthClientId: input.oauthClientId,
      cognitoUsername: input.cognitoUsername,
      status: 'active',
      scopeLevel: input.scopeLevel ?? 'read',
      connectorKind: input.connectorKind ?? null,
      generation: existing == null ? 1 : existing.generation + 1,
      cognitoOriginJti: input.cognitoOriginJti,
      cognitoRefreshCiphertext: ciphertext,
      connectorRefreshHash: null,
      previousConnectorRefreshHash: null,
      refreshGeneration: 0,
      connectorRefreshExpiresAt: null,
      connectorRefreshIdleExpiresAt: null,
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
    return { grant, replaced, previousScopeLevel: existing?.scopeLevel ?? null }
  }

  /**
   * Session downgrade. Settings cannot turn write on. An already-read grant
   * writes no scope-change row. A missing or inactive grant is left alone.
   */
  async downgradeToRead(
    userId: number,
    oauthClientId: string,
    actorOrgId: number,
    audit: AssistantAuditWriter,
  ): Promise<'downgraded' | 'unchanged' | 'missing'> {
    const row = await this.uow.grants.findByUserClient(userId, oauthClientId)
    if (row == null) return 'missing'
    if (row.status !== 'active' || row.scopeLevel !== 'read_write') return 'unchanged'
    const won = await this.uow.grants.setScopeLevel(row.id, row.generation, 'read')
    if (!won) return 'unchanged'
    await audit.record({
      action: 'assistant.scope_change',
      resourceId: row.id,
      actorUserId: userId,
      actorOrgId,
      details: { before: 'read_write', after: 'read', grantSlug: row.slug },
    })
    return 'downgraded'
  }

  async recordConnect(
    audit: AssistantAuditWriter,
    input: GrantInstallInput,
    grant: AssistantGrantRow,
    replaced: boolean,
    previousCognitoRevoke: PreviousRevokeOutcome = 'none',
  ): Promise<void> {
    await audit.record({
      action: 'assistant.connect',
      resourceId: grant.id,
      actorUserId: input.userId,
      actorOrgId: input.actorOrgId,
      details: {
        authMethod: 'oauth_bearer_assistant',
        oauthClientId: input.oauthClientId,
        grantSlug: grant.slug,
        ...(replaced ? { replaced: true } : {}),
        ...(previousCognitoRevoke === 'none' ? {} : { previousCognitoRevoke }),
      },
    })
  }

  /**
   * Mint the access token first. The opaque refresh moves only after Cognito
   * returns. A mint failure leaves the presented token current.
   */
  async rotate(
    presented: string,
    actorOrgId: number,
    audit: AssistantAuditWriter,
    mintAccess: (grant: AssistantGrantRow) => Promise<string>,
  ): Promise<RotateResult> {
    const hash = sha256Hex(presented)
    const current = await this.uow.grants.findByConnectorHash(hash)
    if (current != null && current.status === 'active') {
      const now = this.now()
      if (opaqueExpired(current, now) || current.connectorRefreshExpiresAt == null) {
        return { ok: false, error: 'invalid_grant', revoked: false }
      }
      let accessToken: string
      try {
        accessToken = await mintAccess(current)
      } catch {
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
        if (grant == null || grant.status !== 'active') {
          return { ok: false, error: 'invalid_grant', revoked: false }
        }
        return { ok: true, opaqueRefresh: opaque, accessToken, grant }
      }
    }
    const previous = await this.uow.grants.findByPreviousHash(hash)
    if (previous != null && previous.status === 'active') {
      await this.revokeRow(previous, actorOrgId, 'refresh_reuse', audit)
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
    audit: AssistantAuditWriter,
  ): Promise<'ok' | 'failed' | 'none'> {
    const now = this.now()
    const revoked = await this.uow.grants.revokeActive(row.id, row.generation, now)
    const target = revoked ?? row
    const cognito = await this.retryCognito(target)
    if (revoked == null) return cognito
    await audit.record({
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
  async disconnect(
    userId: number,
    oauthClientId: string,
    actorOrgId: number,
    audit: AssistantAuditWriter,
  ): Promise<void> {
    const row = await this.uow.grants.findByUserClient(userId, oauthClientId)
    if (row == null) return
    if (row.status === 'revoked') {
      await this.retryCognito(row)
      return
    }
    await this.revokeRow(row, actorOrgId, 'disconnect', audit)
  }

  /**
   * Mint the opaque connector refresh at code-consume time. The hash is written
   * only while the grant is active and no hash is stored yet.
   */
  async claimOpaqueRefresh(row: AssistantGrantRow): Promise<string | null> {
    if (row.status !== 'active') return null
    const opaque = randomToken()
    const now = this.now()
    const absolute = new Date(now.getTime() + ASSISTANT_OPAQUE_ABSOLUTE_MS)
    const won = await this.uow.grants.claimOpaqueRefresh({
      id: row.id,
      newHash: sha256Hex(opaque),
      absoluteExpiresAt: absolute,
      idleExpiresAt: idleExpiry(now, absolute),
    })
    return won ? opaque : null
  }

  async readCognitoRefresh(row: AssistantGrantRow): Promise<string | null> {
    if (row.cognitoRefreshCiphertext == null) return null
    const plain = await this.cipher.decrypt(
      GRANT_REFRESH_PURPOSE,
      subject(row.slug),
      row.cognitoRefreshCiphertext,
    )
    return plain
  }

  /** Replace ciphertext when Cognito rotates the refresh token. Active grants only. */
  async noteRotatedCognitoRefresh(row: AssistantGrantRow, cognitoRefresh: string): Promise<void> {
    if (row.status !== 'active') return
    const current = await this.readCognitoRefresh(row)
    if (current === cognitoRefresh) return
    const next = await this.cipher.encrypt(GRANT_REFRESH_PURPOSE, subject(row.slug), cognitoRefresh)
    await this.uow.grants.setActiveCiphertext(row.id, row.generation, next)
  }

  /**
   * Best-effort post-commit Cognito refresh-token revocation for grants already
   * marked `revoked` inside an operator-status or deactivation transaction.
   * Never throws: on failure, logs `assistant_cognito_revoke_pending` and leaves
   * the ciphertext intact for the background retry / reconnect sweep.
   */
  async revokeCognitoAfterTx(
    revoked: ReadonlyArray<{
      grantId: number
      grantSlug: string
      generation: number
      cognitoRefreshCiphertext: string | null
    }>,
  ): Promise<void> {
    for (const item of revoked) {
      if (item.cognitoRefreshCiphertext == null) continue
      const row = {
        id: item.grantId,
        slug: item.grantSlug,
        generation: item.generation,
        cognitoRefreshCiphertext: item.cognitoRefreshCiphertext,
      } as AssistantGrantRow
      await this.retryCognito(row)
    }
  }

  private async retryCognito(row: AssistantGrantRow): Promise<'ok' | 'failed' | 'none'> {
    const expectedCiphertext = row.cognitoRefreshCiphertext
    if (expectedCiphertext == null) return 'none'
    try {
      const refresh = await this.readCognitoRefresh(row)
      if (refresh == null || refresh.length === 0) return 'none'
      await this.revokeCognito(refresh)
      await this.uow.grants.clearRevokedCiphertext({
        id: row.id,
        expectedCiphertext,
        generation: row.generation,
      })
      return 'ok'
    } catch (err) {
      console.info(
        JSON.stringify({
          event: 'assistant_cognito_revoke_pending',
          grantSlug: row.slug,
          ...revokeFailureFields(err),
        }),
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
