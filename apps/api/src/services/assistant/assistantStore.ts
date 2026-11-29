import type { AssistantConnectorKind } from '@quiver/types'

export type AssistantGrantStatus = 'active' | 'revoked'
export type AssistantScopeLevel = 'read' | 'read_write'
export type AssistantTxKind = 'settings' | 'connector'

export type AssistantGrantRow = {
  id: number
  slug: string
  userId: number
  oauthClientId: string
  cognitoUsername: string
  status: AssistantGrantStatus
  scopeLevel: AssistantScopeLevel
  connectorKind: AssistantConnectorKind | null
  generation: number
  cognitoOriginJti: string | null
  cognitoRefreshCiphertext: string | null
  connectorRefreshHash: string | null
  previousConnectorRefreshHash: string | null
  refreshGeneration: number
  connectorRefreshExpiresAt: Date | null
  connectorRefreshIdleExpiresAt: Date | null
  connectedAt: Date
  revokedAt: Date | null
}

export type AssistantTxRow = {
  id: number
  slug: string
  kind: AssistantTxKind
  userId: number | null
  connectorRedirectUri: string | null
  connectorState: string | null
  connectorCodeChallenge: string | null
  cognitoPkceVerifierCiphertext: string | null
  cognitoRefreshCiphertext: string | null
  cognitoUsername: string | null
  cognitoOriginJti: string | null
  cognitoStateHash: string
  nonceHash: string
  csrfTokenHash: string
  authorizationCodeHash: string | null
  expiresAt: Date
  codeExpiresAt: Date | null
  consumedAt: Date | null
  connectorRequestedWrite: boolean
  tokenHasWrite: boolean
}

export interface GrantStore {
  findByUserClient(userId: number, oauthClientId: string): Promise<AssistantGrantRow | null>
  findByConnectorHash(hash: string): Promise<AssistantGrantRow | null>
  findByPreviousHash(hash: string): Promise<AssistantGrantRow | null>
  findById(id: number): Promise<AssistantGrantRow | null>
  insert(row: Omit<AssistantGrantRow, 'id'>): Promise<AssistantGrantRow>
  replace(row: AssistantGrantRow): Promise<void>
  compareAndSwapRefresh(args: {
    id: number
    expectedHash: string
    newHash: string
    idleExpiresAt: Date
  }): Promise<boolean>
  /**
   * Active → revoked for the generation the caller read. Nulls both connector
   * hashes so a dead token is not reuse against the next grant. A reconnect
   * that reused the row id and moved generation does not match.
   */
  revokeActive(id: number, generation: number, revokedAt: Date): Promise<AssistantGrantRow | null>
  /**
   * Null the ciphertext only while this exact revoked generation still holds it.
   * A reconnect reuses the row id and must keep the new refresh.
   */
  clearRevokedCiphertext(args: {
    id: number
    expectedCiphertext: string
    generation: number
  }): Promise<boolean>
  /**
   * Cognito refresh rotation. Writes only while this generation is still active.
   * A reconnect reuses the row id and increments generation.
   */
  setActiveCiphertext(id: number, generation: number, ciphertext: string): Promise<boolean>
  /**
   * First opaque refresh for a grant. Wins only when the row is active and the
   * hash is still null.
   */
  claimOpaqueRefresh(args: {
    id: number
    newHash: string
    absoluteExpiresAt: Date
    idleExpiresAt: Date
  }): Promise<boolean>
  /** Active row only, and only while `generation` is still the one the caller read. */
  setScopeLevel(id: number, generation: number, scopeLevel: AssistantScopeLevel): Promise<boolean>
}

export type CodeConsumeResult = 'consumed' | 'missing' | 'replay' | 'expired'

export interface TxStore {
  insert(row: Omit<AssistantTxRow, 'id'>): Promise<AssistantTxRow>
  findBySlug(slug: string): Promise<AssistantTxRow | null>
  findByStateHash(hash: string): Promise<AssistantTxRow | null>
  findByCodeHash(hash: string): Promise<AssistantTxRow | null>
  update(row: AssistantTxRow): Promise<void>
  deleteById(id: number): Promise<void>
  listExpiredWithoutCode(now: Date, limit: number): Promise<AssistantTxRow[]>
  /** Unconsumed authorization codes whose code TTL has passed. */
  listExpiredCodes(now: Date, limit: number): Promise<AssistantTxRow[]>
  /**
   * Single-use CSRF. Returns true only when the hash matches, the row is unexpired,
   * and a pending Cognito refresh is present. A second call loses.
   */
  claimApprove(
    slug: string,
    expectedCsrfHash: string,
    consumedHash: string,
    now: Date,
  ): Promise<boolean>
  consumeCode(hash: string, now: Date): Promise<CodeConsumeResult>
}

export type AssistantStoreScope = { grants: GrantStore; txs: TxStore }

export interface AssistantUnitOfWork {
  grants: GrantStore
  txs: TxStore
  run<T>(fn: (scope: AssistantStoreScope) => Promise<T>): Promise<T>
}
