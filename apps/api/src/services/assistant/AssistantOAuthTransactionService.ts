import { generateSlug, type AssistantConnectorKind } from '@quiver/types'
import type { FieldPurpose } from '../crypto/EncryptedFieldService'
import {
  ASSISTANT_CODE_TTL_MS,
  ASSISTANT_EXPIRY_CLEANUP_CAP,
  ASSISTANT_TX_TTL_MS,
  pkceS256Challenge,
  randomToken,
  sha256Hex,
} from './assistantCrypto'
import type {
  AssistantAuditWriter,
  AssistantCipher,
  AssistantGrantService,
} from './AssistantGrantService'
import { silentAssistantAudit } from './AssistantGrantService'
import type {
  AssistantScopeLevel,
  AssistantTxKind,
  AssistantTxRow,
  AssistantUnitOfWork,
} from './assistantStore'

const PKCE_PURPOSE = 'assistant_oauth_transaction.pkce_verifier' as const satisfies FieldPurpose
const PENDING_PURPOSE =
  'assistant_oauth_transaction.cognito_refresh' as const satisfies FieldPurpose

function txSubject(slug: string): string {
  return `assistant_oauth_transaction:${slug}`
}

export type InsertConnectorInput = {
  redirectUri: string
  connectorState: string
  codeChallenge: string
  /** True when the connector asked for the exact read-and-write scope set. */
  requestedWrite?: boolean
}

export type InsertResult = {
  row: AssistantTxRow
  cognitoState: string
  nonce: string
  pkceVerifier: string
  codeChallenge: string
}

export type CallbackBindInput = {
  state: string
  cognitoRefresh: string
  cognitoUsername: string
  cognitoOriginJti: string | null
  userId: number
  nonce: string
  /** Absent is treated as false, so a caller that forgets the field cannot grant write. */
  tokenHasWrite?: boolean
}

export type ApproveInput = {
  slug: string
  csrfToken: string
  userId: number
  actorOrgId: number
  oauthClientId: string
  /** Absent is read. Write is stored only when the consent path passes read_write. */
  scopeLevel?: AssistantScopeLevel
  /** Connector kind derived from redirect URI at approve time. */
  connectorKind?: AssistantConnectorKind | null
}

export type ApproveResult = {
  kind: AssistantTxKind
  code: string | null
  redirectUri: string | null
  connectorState: string | null
  grantId: number
}

export class AssistantOAuthTransactionService {
  constructor(
    private readonly uow: AssistantUnitOfWork,
    private readonly grants: AssistantGrantService,
    private readonly cipher: AssistantCipher,
    private readonly revokeCognito: (refreshToken: string) => Promise<void>,
    private readonly now: () => Date = () => new Date(),
    private readonly orgIdForUser: (userId: number) => Promise<number> = async () => 0,
    /** Tests observe cleanup. Production does not retain the promise. */
    private readonly onCleanup: (job: Promise<void>) => void = () => undefined,
  ) {}

  async insertConnector(input: InsertConnectorInput): Promise<InsertResult> {
    this.scheduleCleanup()
    return this.insertRow('connector', input)
  }

  async insertSettings(csrfToken: string): Promise<InsertResult> {
    this.scheduleCleanup()
    return this.insertRow('settings', null, csrfToken)
  }

  async findByState(state: string): Promise<AssistantTxRow | null> {
    return this.uow.txs.findByStateHash(sha256Hex(state))
  }

  async findBySlug(slug: string): Promise<AssistantTxRow | null> {
    return this.uow.txs.findBySlug(slug)
  }

  async pkceVerifier(row: AssistantTxRow): Promise<string> {
    if (row.cognitoPkceVerifierCiphertext == null) {
      throw new Error('missing pkce verifier')
    }
    return this.cipher.decrypt(PKCE_PURPOSE, txSubject(row.slug), row.cognitoPkceVerifierCiphertext)
  }

  async bindCallback(
    input: CallbackBindInput,
  ): Promise<{ row: AssistantTxRow; csrfToken: string } | null> {
    const row = await this.findByState(input.state)
    if (row == null || row.expiresAt <= this.now()) return null
    if (row.nonceHash !== sha256Hex(input.nonce)) return null
    const ciphertext = await this.cipher.encrypt(
      PENDING_PURPOSE,
      txSubject(row.slug),
      input.cognitoRefresh,
    )
    const csrfToken = randomToken()
    const next: AssistantTxRow = {
      ...row,
      userId: input.userId,
      cognitoRefreshCiphertext: ciphertext,
      cognitoUsername: input.cognitoUsername,
      cognitoOriginJti: input.cognitoOriginJti,
      csrfTokenHash: sha256Hex(csrfToken),
      tokenHasWrite: input.tokenHasWrite === true,
    }
    await this.uow.txs.update(next)
    return { row: next, csrfToken }
  }

  /** CSRF plaintext returned to the consent form. Stored only as a hash. */
  async rotateCsrf(slug: string): Promise<string | null> {
    const row = await this.uow.txs.findBySlug(slug)
    if (row == null || row.expiresAt <= this.now()) return null
    const csrf = randomToken()
    await this.uow.txs.update({ ...row, csrfTokenHash: sha256Hex(csrf) })
    return csrf
  }

  async approve(
    input: ApproveInput,
    audit: AssistantAuditWriter = silentAssistantAudit,
  ): Promise<ApproveResult | 'csrf' | 'expired' | 'missing'> {
    const loaded = await this.uow.txs.findBySlug(input.slug)
    if (loaded == null) return 'missing'
    if (loaded.expiresAt <= this.now()) return 'expired'
    if (loaded.csrfTokenHash !== sha256Hex(input.csrfToken)) return 'csrf'
    if (loaded.cognitoRefreshCiphertext == null || loaded.cognitoUsername == null) return 'missing'
    const claimed = await this.uow.txs.claimApprove(
      input.slug,
      sha256Hex(input.csrfToken),
      sha256Hex(`consumed:${randomToken()}`),
      this.now(),
    )
    if (!claimed) return 'csrf'
    const refresh = await this.cipher.decrypt(
      PENDING_PURPOSE,
      txSubject(loaded.slug),
      loaded.cognitoRefreshCiphertext,
    )
    const previousRevoke = await this.grants.revokePreviousCognito(
      input.userId,
      input.oauthClientId,
    )
    const installed = await this.uow.run(async (scope) => {
      const written = await this.grants.installOn(scope.grants, {
        userId: input.userId,
        actorOrgId: input.actorOrgId,
        oauthClientId: input.oauthClientId,
        cognitoRefresh: refresh,
        cognitoUsername: loaded.cognitoUsername ?? '',
        cognitoOriginJti: loaded.cognitoOriginJti,
        scopeLevel: input.scopeLevel ?? 'read',
        connectorKind: input.connectorKind ?? null,
      })
      let code: string | null = null
      const next: AssistantTxRow = {
        ...loaded,
        cognitoRefreshCiphertext: null,
        userId: input.userId,
        csrfTokenHash: sha256Hex(`consumed:${loaded.slug}`),
      }
      if (loaded.kind === 'connector') {
        code = randomToken()
        next.authorizationCodeHash = sha256Hex(code)
        next.codeExpiresAt = new Date(this.now().getTime() + ASSISTANT_CODE_TTL_MS)
      }
      await scope.txs.update(next)
      return { written, code }
    })
    await this.grants.recordConnect(
      audit,
      {
        userId: input.userId,
        actorOrgId: input.actorOrgId,
        oauthClientId: input.oauthClientId,
        cognitoUsername: loaded.cognitoUsername ?? '',
        cognitoRefresh: refresh,
        cognitoOriginJti: loaded.cognitoOriginJti,
      },
      installed.written.grant,
      installed.written.replaced,
      previousRevoke,
    )
    const previous = installed.written.previousScopeLevel
    if (previous != null && previous !== installed.written.grant.scopeLevel) {
      await audit.record({
        action: 'assistant.scope_change',
        resourceId: installed.written.grant.id,
        actorUserId: input.userId,
        actorOrgId: input.actorOrgId,
        details: {
          before: previous,
          after: installed.written.grant.scopeLevel,
          grantSlug: installed.written.grant.slug,
        },
      })
    }
    return {
      kind: loaded.kind,
      code: installed.code,
      redirectUri: loaded.connectorRedirectUri,
      connectorState: loaded.connectorState,
      grantId: installed.written.grant.id,
    }
  }

  async deny(
    slug: string,
    csrfToken: string,
  ): Promise<
    | { ok: true; kind: AssistantTxKind; redirectUri: string | null; connectorState: string | null }
    | 'csrf'
    | 'missing'
  > {
    const row = await this.uow.txs.findBySlug(slug)
    if (row == null) return 'missing'
    if (row.csrfTokenHash !== sha256Hex(csrfToken)) return 'csrf'
    if (row.cognitoRefreshCiphertext != null) {
      try {
        const refresh = await this.cipher.decrypt(
          PENDING_PURPOSE,
          txSubject(row.slug),
          row.cognitoRefreshCiphertext,
        )
        await this.revokeCognito(refresh)
        await this.uow.txs.update({ ...row, cognitoRefreshCiphertext: null })
      } catch {
        // Ciphertext stays for a later insert's cleanup.
      }
    }
    return {
      ok: true,
      kind: row.kind,
      redirectUri: row.connectorRedirectUri,
      connectorState: row.connectorState,
    }
  }

  async consumeCode(
    args: {
      code: string
      redirectUri: string
      codeVerifier: string
      oauthClientId: string
    },
    audit: AssistantAuditWriter = silentAssistantAudit,
  ): Promise<
    { ok: true; userId: number; connectorRefresh: string } | { ok: false; error: 'invalid_grant' }
  > {
    const hash = sha256Hex(args.code)
    const row = await this.uow.txs.findByCodeHash(hash)
    if (row == null || row.userId == null) return { ok: false, error: 'invalid_grant' }
    if (row.connectorRedirectUri !== args.redirectUri) return { ok: false, error: 'invalid_grant' }
    if (row.connectorCodeChallenge == null) return { ok: false, error: 'invalid_grant' }
    if (pkceS256Challenge(args.codeVerifier) !== row.connectorCodeChallenge) {
      return { ok: false, error: 'invalid_grant' }
    }
    const consumed = await this.uow.txs.consumeCode(hash, this.now())
    if (consumed === 'replay') {
      const grant = await this.grants.findForUser(row.userId, args.oauthClientId)
      if (grant != null && grant.status === 'active') {
        const actorOrgId = await this.orgIdForUser(row.userId)
        await this.grants.revokeRow(grant, actorOrgId, 'code_replay', audit)
      }
      return { ok: false, error: 'invalid_grant' }
    }
    if (consumed !== 'consumed') return { ok: false, error: 'invalid_grant' }
    const grant = await this.grants.findForUser(row.userId, args.oauthClientId)
    if (grant == null || grant.status !== 'active') return { ok: false, error: 'invalid_grant' }
    const connectorRefresh = await this.grants.claimOpaqueRefresh(grant)
    if (connectorRefresh == null) return { ok: false, error: 'invalid_grant' }
    return { ok: true, userId: row.userId, connectorRefresh }
  }

  private scheduleCleanup(): void {
    const job = this.cleanupExpired().catch(() => {
      // A cleanup failure must not fail the insert that scheduled it.
    })
    this.onCleanup(job)
  }

  private async cleanupExpired(): Promise<void> {
    const rows = await this.uow.txs.listExpiredWithoutCode(this.now(), ASSISTANT_EXPIRY_CLEANUP_CAP)
    for (const row of rows) {
      if (row.cognitoRefreshCiphertext == null) {
        await this.uow.txs.deleteById(row.id)
      }
    }
    const pending = rows.filter((row) => row.cognitoRefreshCiphertext != null)
    await Promise.all(pending.map((row) => this.revokeExpired(row)))
    await this.clearExpiredCodes()
  }

  /** A code that was never redeemed cannot be presented later, and its hash is cleared. */
  private async clearExpiredCodes(): Promise<void> {
    const rows = await this.uow.txs.listExpiredCodes(this.now(), ASSISTANT_EXPIRY_CLEANUP_CAP)
    for (const row of rows) {
      const current = await this.uow.txs.findBySlug(row.slug)
      if (
        current == null ||
        current.consumedAt != null ||
        current.authorizationCodeHash == null ||
        current.codeExpiresAt == null ||
        current.codeExpiresAt > this.now()
      ) {
        continue
      }
      await this.uow.txs.update({
        ...current,
        authorizationCodeHash: null,
        codeExpiresAt: null,
      })
    }
  }

  private async revokeExpired(row: AssistantTxRow): Promise<void> {
    const current = await this.uow.txs.findBySlug(row.slug)
    if (
      current == null ||
      current.authorizationCodeHash != null ||
      current.cognitoRefreshCiphertext == null
    ) {
      return
    }
    try {
      const refresh = await this.cipher.decrypt(
        PENDING_PURPOSE,
        txSubject(current.slug),
        current.cognitoRefreshCiphertext,
      )
      await this.revokeCognito(refresh)
      await this.uow.txs.deleteById(current.id)
    } catch {
      // Leave the row. A later insert tries again.
    }
  }

  private async insertRow(
    kind: AssistantTxKind,
    connector: InsertConnectorInput | null,
    settingsCsrf?: string,
  ): Promise<InsertResult> {
    const slug = generateSlug()
    const cognitoState = randomToken()
    const nonce = randomToken()
    const pkceVerifier = randomToken()
    const csrf = settingsCsrf ?? randomToken()
    const pkceCipher = await this.cipher.encrypt(PKCE_PURPOSE, txSubject(slug), pkceVerifier)
    const row = await this.uow.txs.insert({
      slug,
      kind,
      userId: null,
      connectorRedirectUri: connector?.redirectUri ?? null,
      connectorState: connector?.connectorState ?? null,
      connectorCodeChallenge: connector?.codeChallenge ?? null,
      cognitoPkceVerifierCiphertext: pkceCipher,
      cognitoRefreshCiphertext: null,
      cognitoUsername: null,
      cognitoOriginJti: null,
      cognitoStateHash: sha256Hex(cognitoState),
      nonceHash: sha256Hex(nonce),
      csrfTokenHash: sha256Hex(csrf),
      authorizationCodeHash: null,
      expiresAt: new Date(this.now().getTime() + ASSISTANT_TX_TTL_MS),
      codeExpiresAt: null,
      consumedAt: null,
      connectorRequestedWrite: connector?.requestedWrite === true,
      tokenHasWrite: false,
    })
    return {
      row,
      cognitoState,
      nonce,
      pkceVerifier,
      codeChallenge: pkceS256Challenge(pkceVerifier),
    }
  }
}
