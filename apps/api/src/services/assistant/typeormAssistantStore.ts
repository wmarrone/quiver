import { IsNull, LessThan, Not, type DataSource, type EntityManager } from 'typeorm'
import { AssistantOauthGrant } from '../../entities/AssistantOauthGrant'
import { AssistantOauthTransaction } from '../../entities/AssistantOauthTransaction'
import type {
  AssistantGrantRow,
  AssistantStoreScope,
  AssistantTxRow,
  AssistantUnitOfWork,
  CodeConsumeResult,
  GrantStore,
  TxStore,
} from './assistantStore'

/** mysql2 returns either a header object or a one-element header array. */
export function queryAffectedRows(result: unknown): number {
  const header = (
    result != null && typeof result === 'object' && 'affectedRows' in result
      ? result
      : Array.isArray(result)
        ? result[0]
        : null
  ) as { affectedRows?: number } | null
  return Number(header?.affectedRows ?? 0)
}

function toGrant(row: AssistantOauthGrant): AssistantGrantRow {
  return {
    id: row.id,
    slug: row.slug,
    userId: row.userId,
    oauthClientId: row.oauthClientId,
    cognitoUsername: row.cognitoUsername,
    status: row.status,
    scopeLevel: row.scopeLevel === 'read_write' ? 'read_write' : 'read',
    connectorKind: row.connectorKind ?? null,
    generation: row.generation,
    cognitoOriginJti: row.cognitoOriginJti,
    cognitoRefreshCiphertext: row.cognitoRefreshCiphertext,
    connectorRefreshHash: row.connectorRefreshHash,
    previousConnectorRefreshHash: row.previousConnectorRefreshHash,
    refreshGeneration: row.refreshGeneration,
    connectorRefreshExpiresAt: row.connectorRefreshExpiresAt,
    connectorRefreshIdleExpiresAt: row.connectorRefreshIdleExpiresAt,
    connectedAt: row.connectedAt,
    revokedAt: row.revokedAt,
  }
}

function toTx(row: AssistantOauthTransaction): AssistantTxRow {
  return {
    id: row.id,
    slug: row.slug,
    kind: row.kind,
    userId: row.userId,
    connectorRedirectUri: row.connectorRedirectUri,
    connectorState: row.connectorState,
    connectorCodeChallenge: row.connectorCodeChallenge,
    cognitoPkceVerifierCiphertext: row.cognitoPkceVerifierCiphertext,
    cognitoRefreshCiphertext: row.cognitoRefreshCiphertext,
    cognitoUsername: row.cognitoUsername,
    cognitoOriginJti: row.cognitoOriginJti,
    cognitoStateHash: row.cognitoStateHash,
    nonceHash: row.nonceHash,
    csrfTokenHash: row.csrfTokenHash,
    authorizationCodeHash: row.authorizationCodeHash,
    expiresAt: row.expiresAt,
    codeExpiresAt: row.codeExpiresAt,
    consumedAt: row.consumedAt,
    connectorRequestedWrite: row.connectorRequestedWrite === true,
    tokenHasWrite: row.tokenHasWrite === true,
  }
}

class TypeOrmGrantStore implements GrantStore {
  constructor(private readonly em: EntityManager) {}

  private repo() {
    return this.em.getRepository(AssistantOauthGrant)
  }

  async findByUserClient(userId: number, oauthClientId: string): Promise<AssistantGrantRow | null> {
    const row = await this.repo().findOne({ where: { userId, oauthClientId } })
    return row == null ? null : toGrant(row)
  }

  async findByConnectorHash(hash: string): Promise<AssistantGrantRow | null> {
    const row = await this.repo().findOne({ where: { connectorRefreshHash: hash } })
    return row == null ? null : toGrant(row)
  }

  async findByPreviousHash(hash: string): Promise<AssistantGrantRow | null> {
    const row = await this.repo().findOne({ where: { previousConnectorRefreshHash: hash } })
    return row == null ? null : toGrant(row)
  }

  async findById(id: number): Promise<AssistantGrantRow | null> {
    const row = await this.repo().findOne({ where: { id } })
    return row == null ? null : toGrant(row)
  }

  async insert(row: Omit<AssistantGrantRow, 'id'>): Promise<AssistantGrantRow> {
    const saved = await this.repo().save(this.repo().create(row))
    return toGrant(saved)
  }

  async replace(row: AssistantGrantRow): Promise<void> {
    await this.repo().save(row)
  }

  async compareAndSwapRefresh(args: {
    id: number
    expectedHash: string
    newHash: string
    idleExpiresAt: Date
  }): Promise<boolean> {
    const result = await this.repo()
      .createQueryBuilder()
      .update(AssistantOauthGrant)
      .set({
        connectorRefreshHash: args.newHash,
        previousConnectorRefreshHash: args.expectedHash,
        refreshGeneration: () => '`refresh_generation` + 1',
        connectorRefreshIdleExpiresAt: args.idleExpiresAt,
      })
      .where('id = :id AND status = :status AND connector_refresh_hash = :hash', {
        id: args.id,
        status: 'active',
        hash: args.expectedHash,
      })
      .execute()
    return (result.affected ?? 0) > 0
  }

  async revokeActive(
    id: number,
    generation: number,
    revokedAt: Date,
  ): Promise<AssistantGrantRow | null> {
    const result = await this.repo()
      .createQueryBuilder()
      .update(AssistantOauthGrant)
      .set({
        status: 'revoked',
        revokedAt,
        connectorRefreshHash: null,
        previousConnectorRefreshHash: null,
      })
      .where('id = :id AND status = :status AND generation = :generation', {
        id,
        status: 'active',
        generation,
      })
      .execute()
    if ((result.affected ?? 0) < 1) return null
    return this.findById(id)
  }

  async clearRevokedCiphertext(args: {
    id: number
    expectedCiphertext: string
    generation: number
  }): Promise<boolean> {
    const result = await this.repo()
      .createQueryBuilder()
      .update(AssistantOauthGrant)
      .set({ cognitoRefreshCiphertext: null })
      .where(
        'id = :id AND status = :status AND generation = :generation AND cognito_refresh_ciphertext = :ciphertext',
        {
          id: args.id,
          status: 'revoked',
          generation: args.generation,
          ciphertext: args.expectedCiphertext,
        },
      )
      .execute()
    return (result.affected ?? 0) > 0
  }

  async setActiveCiphertext(id: number, generation: number, ciphertext: string): Promise<boolean> {
    const result = await this.repo()
      .createQueryBuilder()
      .update(AssistantOauthGrant)
      .set({ cognitoRefreshCiphertext: ciphertext })
      .where('id = :id AND status = :status AND generation = :generation', {
        id,
        status: 'active',
        generation,
      })
      .execute()
    return (result.affected ?? 0) > 0
  }

  async setScopeLevel(
    id: number,
    generation: number,
    scopeLevel: AssistantGrantRow['scopeLevel'],
  ): Promise<boolean> {
    const result = await this.repo()
      .createQueryBuilder()
      .update(AssistantOauthGrant)
      .set({ scopeLevel })
      .where('id = :id AND status = :status AND generation = :generation', {
        id,
        status: 'active',
        generation,
      })
      .execute()
    return (result.affected ?? 0) > 0
  }

  async claimOpaqueRefresh(args: {
    id: number
    newHash: string
    absoluteExpiresAt: Date
    idleExpiresAt: Date
  }): Promise<boolean> {
    const result = await this.repo()
      .createQueryBuilder()
      .update(AssistantOauthGrant)
      .set({
        connectorRefreshHash: args.newHash,
        connectorRefreshExpiresAt: args.absoluteExpiresAt,
        connectorRefreshIdleExpiresAt: args.idleExpiresAt,
      })
      .where('id = :id AND status = :status AND connector_refresh_hash IS NULL', {
        id: args.id,
        status: 'active',
      })
      .execute()
    return (result.affected ?? 0) > 0
  }
}

class TypeOrmTxStore implements TxStore {
  constructor(private readonly em: EntityManager) {}

  private repo() {
    return this.em.getRepository(AssistantOauthTransaction)
  }

  async insert(row: Omit<AssistantTxRow, 'id'>): Promise<AssistantTxRow> {
    const saved = await this.repo().save(this.repo().create(row))
    return toTx(saved)
  }

  async findBySlug(slug: string): Promise<AssistantTxRow | null> {
    const row = await this.repo().findOne({ where: { slug } })
    return row == null ? null : toTx(row)
  }

  async findByStateHash(hash: string): Promise<AssistantTxRow | null> {
    const row = await this.repo().findOne({ where: { cognitoStateHash: hash } })
    return row == null ? null : toTx(row)
  }

  async findByCodeHash(hash: string): Promise<AssistantTxRow | null> {
    const row = await this.repo().findOne({ where: { authorizationCodeHash: hash } })
    return row == null ? null : toTx(row)
  }

  async update(row: AssistantTxRow): Promise<void> {
    await this.repo().save(row)
  }

  async deleteById(id: number): Promise<void> {
    await this.repo().delete({ id })
  }

  async listExpiredWithoutCode(now: Date, limit: number): Promise<AssistantTxRow[]> {
    const rows = await this.repo().find({
      where: { expiresAt: LessThan(now), authorizationCodeHash: IsNull() },
      order: { expiresAt: 'ASC' },
      take: limit,
    })
    return rows.map(toTx)
  }

  async listExpiredCodes(now: Date, limit: number): Promise<AssistantTxRow[]> {
    const rows = await this.repo().find({
      where: {
        codeExpiresAt: LessThan(now),
        consumedAt: IsNull(),
        authorizationCodeHash: Not(IsNull()),
      },
      order: { codeExpiresAt: 'ASC' },
      take: limit,
    })
    return rows.map(toTx)
  }

  async claimApprove(
    slug: string,
    expectedCsrfHash: string,
    consumedHash: string,
    now: Date,
  ): Promise<boolean> {
    const result = await this.repo()
      .createQueryBuilder()
      .update(AssistantOauthTransaction)
      .set({ csrfTokenHash: consumedHash })
      .where(
        'slug = :slug AND csrf_token_hash = :expected AND expires_at > :now AND cognito_refresh_ciphertext IS NOT NULL AND cognito_username IS NOT NULL',
        { slug, expected: expectedCsrfHash, now },
      )
      .execute()
    return (result.affected ?? 0) > 0
  }

  async consumeCode(hash: string, now: Date): Promise<CodeConsumeResult> {
    const result = await this.em.query(
      `UPDATE \`assistant_oauth_transaction\`
       SET \`consumed_at\` = ?
       WHERE \`authorization_code_hash\` = ?
         AND \`consumed_at\` IS NULL
         AND \`code_expires_at\` > ?
         AND \`expires_at\` > ?`,
      [now, hash, now, now],
    )
    const affected = queryAffectedRows(result)
    if (affected > 0) return 'consumed'
    const row = await this.findByCodeHash(hash)
    if (row == null) return 'missing'
    if (row.consumedAt != null) return 'replay'
    return 'expired'
  }
}

export class TypeOrmAssistantUnitOfWork implements AssistantUnitOfWork {
  constructor(private readonly dataSource: DataSource) {}

  get grants(): GrantStore {
    return new TypeOrmGrantStore(this.dataSource.manager)
  }

  get txs(): TxStore {
    return new TypeOrmTxStore(this.dataSource.manager)
  }

  async run<T>(fn: (scope: AssistantStoreScope) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(async (em) =>
      fn({ grants: new TypeOrmGrantStore(em), txs: new TypeOrmTxStore(em) }),
    )
  }
}
