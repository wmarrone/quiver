import type {
  AssistantGrantRow,
  AssistantStoreScope,
  AssistantTxRow,
  AssistantUnitOfWork,
  CodeConsumeResult,
  GrantStore,
  TxStore,
} from '../../services/assistant/assistantStore'

function cloneGrant(row: AssistantGrantRow): AssistantGrantRow {
  return { ...row }
}

function cloneTx(row: AssistantTxRow): AssistantTxRow {
  return { ...row }
}

export class MemoryGrantStore implements GrantStore {
  private nextId = 1
  readonly rows = new Map<number, AssistantGrantRow>()

  async findByUserClient(userId: number, oauthClientId: string): Promise<AssistantGrantRow | null> {
    for (const row of this.rows.values()) {
      if (row.userId === userId && row.oauthClientId === oauthClientId) return cloneGrant(row)
    }
    return null
  }

  async findByConnectorHash(hash: string): Promise<AssistantGrantRow | null> {
    for (const row of this.rows.values()) {
      if (row.connectorRefreshHash === hash) return cloneGrant(row)
    }
    return null
  }

  async findByPreviousHash(hash: string): Promise<AssistantGrantRow | null> {
    for (const row of this.rows.values()) {
      if (row.previousConnectorRefreshHash === hash) return cloneGrant(row)
    }
    return null
  }

  async findById(id: number): Promise<AssistantGrantRow | null> {
    const row = this.rows.get(id)
    return row == null ? null : cloneGrant(row)
  }

  async insert(row: Omit<AssistantGrantRow, 'id'>): Promise<AssistantGrantRow> {
    const stored: AssistantGrantRow = { ...row, id: this.nextId++ }
    this.rows.set(stored.id, stored)
    return cloneGrant(stored)
  }

  async replace(row: AssistantGrantRow): Promise<void> {
    if (!this.rows.has(row.id)) throw new Error('grant missing')
    this.rows.set(row.id, { ...row })
  }

  async compareAndSwapRefresh(args: {
    id: number
    expectedHash: string
    newHash: string
    idleExpiresAt: Date
  }): Promise<boolean> {
    const row = this.rows.get(args.id)
    if (row == null || row.status !== 'active' || row.connectorRefreshHash !== args.expectedHash) {
      return false
    }
    row.previousConnectorRefreshHash = args.expectedHash
    row.connectorRefreshHash = args.newHash
    row.refreshGeneration += 1
    row.connectorRefreshIdleExpiresAt = args.idleExpiresAt
    return true
  }

  async revokeActive(
    id: number,
    generation: number,
    revokedAt: Date,
  ): Promise<AssistantGrantRow | null> {
    const row = this.rows.get(id)
    if (row == null || row.status !== 'active' || row.generation !== generation) return null
    row.status = 'revoked'
    row.revokedAt = revokedAt
    row.connectorRefreshHash = null
    row.previousConnectorRefreshHash = null
    return cloneGrant(row)
  }

  async clearRevokedCiphertext(args: {
    id: number
    expectedCiphertext: string
    generation: number
  }): Promise<boolean> {
    const row = this.rows.get(args.id)
    if (
      row == null ||
      row.status !== 'revoked' ||
      row.generation !== args.generation ||
      row.cognitoRefreshCiphertext !== args.expectedCiphertext
    ) {
      return false
    }
    row.cognitoRefreshCiphertext = null
    return true
  }

  async setActiveCiphertext(id: number, generation: number, ciphertext: string): Promise<boolean> {
    const row = this.rows.get(id)
    if (row == null || row.status !== 'active' || row.generation !== generation) return false
    row.cognitoRefreshCiphertext = ciphertext
    return true
  }

  async setScopeLevel(
    id: number,
    generation: number,
    scopeLevel: AssistantGrantRow['scopeLevel'],
  ): Promise<boolean> {
    const row = this.rows.get(id)
    if (row == null || row.status !== 'active' || row.generation !== generation) return false
    row.scopeLevel = scopeLevel
    return true
  }

  async claimOpaqueRefresh(args: {
    id: number
    newHash: string
    absoluteExpiresAt: Date
    idleExpiresAt: Date
  }): Promise<boolean> {
    const row = this.rows.get(args.id)
    if (row == null || row.status !== 'active' || row.connectorRefreshHash != null) return false
    row.connectorRefreshHash = args.newHash
    row.connectorRefreshExpiresAt = args.absoluteExpiresAt
    row.connectorRefreshIdleExpiresAt = args.idleExpiresAt
    return true
  }
}

export class MemoryTxStore implements TxStore {
  private nextId = 1
  readonly rows = new Map<number, AssistantTxRow>()

  async insert(row: Omit<AssistantTxRow, 'id'>): Promise<AssistantTxRow> {
    const stored: AssistantTxRow = { ...row, id: this.nextId++ }
    this.rows.set(stored.id, stored)
    return cloneTx(stored)
  }

  async findBySlug(slug: string): Promise<AssistantTxRow | null> {
    for (const row of this.rows.values()) {
      if (row.slug === slug) return cloneTx(row)
    }
    return null
  }

  async findByStateHash(hash: string): Promise<AssistantTxRow | null> {
    for (const row of this.rows.values()) {
      if (row.cognitoStateHash === hash) return cloneTx(row)
    }
    return null
  }

  async findByCodeHash(hash: string): Promise<AssistantTxRow | null> {
    for (const row of this.rows.values()) {
      if (row.authorizationCodeHash === hash) return cloneTx(row)
    }
    return null
  }

  async update(row: AssistantTxRow): Promise<void> {
    if (!this.rows.has(row.id)) throw new Error('transaction missing')
    this.rows.set(row.id, { ...row })
  }

  async deleteById(id: number): Promise<void> {
    this.rows.delete(id)
  }

  async listExpiredWithoutCode(now: Date, limit: number): Promise<AssistantTxRow[]> {
    const out: AssistantTxRow[] = []
    for (const row of this.rows.values()) {
      if (row.expiresAt < now && row.authorizationCodeHash == null) {
        out.push(cloneTx(row))
        if (out.length >= limit) break
      }
    }
    return out
  }

  async listExpiredCodes(now: Date, limit: number): Promise<AssistantTxRow[]> {
    const out: AssistantTxRow[] = []
    for (const row of this.rows.values()) {
      if (
        row.authorizationCodeHash != null &&
        row.consumedAt == null &&
        row.codeExpiresAt != null &&
        row.codeExpiresAt < now
      ) {
        out.push(cloneTx(row))
        if (out.length >= limit) break
      }
    }
    return out
  }

  async claimApprove(
    slug: string,
    expectedCsrfHash: string,
    consumedHash: string,
    now: Date,
  ): Promise<boolean> {
    for (const row of this.rows.values()) {
      if (row.slug !== slug) continue
      if (row.csrfTokenHash !== expectedCsrfHash) return false
      if (row.expiresAt <= now) return false
      if (row.cognitoRefreshCiphertext == null || row.cognitoUsername == null) return false
      row.csrfTokenHash = consumedHash
      return true
    }
    return false
  }

  async consumeCode(hash: string, now: Date): Promise<CodeConsumeResult> {
    for (const row of this.rows.values()) {
      if (row.authorizationCodeHash !== hash) continue
      if (row.consumedAt != null) return 'replay'
      if (row.codeExpiresAt == null || row.codeExpiresAt <= now || row.expiresAt <= now) {
        return 'expired'
      }
      row.consumedAt = now
      return 'consumed'
    }
    return 'missing'
  }
}

export class MemoryAssistantUnitOfWork implements AssistantUnitOfWork {
  readonly grants: MemoryGrantStore
  readonly txs: MemoryTxStore

  constructor(grants?: MemoryGrantStore, txs?: MemoryTxStore) {
    this.grants = grants ?? new MemoryGrantStore()
    this.txs = txs ?? new MemoryTxStore()
  }

  async run<T>(fn: (scope: AssistantStoreScope) => Promise<T>): Promise<T> {
    return fn({ grants: this.grants, txs: this.txs })
  }
}
