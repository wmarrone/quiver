export type AssistantGrantStatus = 'active' | 'revoked'
export type AssistantTxKind = 'settings' | 'connector'

export type AssistantGrantRow = {
  id: number
  slug: string
  userId: number
  oauthClientId: string
  cognitoUsername: string
  status: AssistantGrantStatus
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
  /** Active → revoked. Keeps `connectorRefreshHash` so a later revoke can find the row. Clears previous. */
  revokeActive(id: number, revokedAt: Date): Promise<AssistantGrantRow | null>
  setCiphertext(id: number, ciphertext: string | null): Promise<void>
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
  consumeCode(hash: string, now: Date): Promise<CodeConsumeResult>
}

export type AssistantStoreScope = { grants: GrantStore; txs: TxStore }

export interface AssistantUnitOfWork {
  grants: GrantStore
  txs: TxStore
  run<T>(fn: (scope: AssistantStoreScope) => Promise<T>): Promise<T>
}
