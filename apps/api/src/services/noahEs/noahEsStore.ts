import { IsNull, type DataSource, type EntityManager, type FindOptionsWhere } from 'typeorm'
import { NoahEsAuthorizationRequest } from '../../entities/NoahEsAuthorizationRequest'
import { NoahEsConnection } from '../../entities/NoahEsConnection'
import { Org } from '../../entities/Org'
import { TypeOrmRateLimitStore } from '../rateLimit/TypeOrmRateLimitStore'
import { isSupersedableTokenState } from './applyNoahEsTransition'
import type { Options } from 'express-rate-limit'

export const NOAH_ES_SUBMIT_WINDOW_MS = 60 * 60 * 1000
export const NOAH_ES_SUBMIT_MAX = 10
export const NOAH_ES_APP_CONNECTION_WINDOW_MS = 60 * 60 * 1000
export const NOAH_ES_APP_CONNECTION_MAX = 50

export type NoahEsOrgRow = {
  id: number
  slug: string
  name: string
  type: number
}

export interface NoahEsStore {
  consumeRate(key: string, max: number, windowMs: number): Promise<boolean>
  findOrgBySlug(slug: string): Promise<NoahEsOrgRow | null>
  findOrgById(id: number): Promise<NoahEsOrgRow | null>
  findConnectionByOrgId(orgId: number, forUpdate?: boolean): Promise<NoahEsConnection | null>
  findConnectionById(id: number, forUpdate?: boolean): Promise<NoahEsConnection | null>
  saveConnection(row: NoahEsConnection): Promise<NoahEsConnection>
  findRequestByTokenHash(hash: Buffer): Promise<NoahEsAuthorizationRequest | null>
  findLatestRequest(connectionId: number): Promise<NoahEsAuthorizationRequest | null>
  /**
   * Sets claimed_tenant_id when it is null or already this tenant.
   * Returns false when a different tenant is already claimed.
   */
  claimTenant(connectionId: number, tenantId: string): Promise<boolean>
  /** Clears the claim only when it is still this tenant. */
  clearClaim(connectionId: number, tenantId: string): Promise<void>
  /**
   * Sets the credentials failure and clears the claim only while this tenant is still
   * claimed and HIMSA has not accepted a tenant. Does not write status or tenant_id.
   */
  recordUnconnectedFailure(connectionId: number, tenantId: string): Promise<void>
  listSupersedableRequests(connectionId: number): Promise<NoahEsAuthorizationRequest[]>
  saveRequest(row: NoahEsAuthorizationRequest): Promise<NoahEsAuthorizationRequest>
  transaction<T>(fn: (store: NoahEsStore) => Promise<T>): Promise<T>
}

type Db = DataSource | EntityManager

export class TypeOrmNoahEsStore implements NoahEsStore {
  constructor(private readonly db: Db) {}

  async consumeRate(key: string, max: number, windowMs: number): Promise<boolean> {
    const store = new TypeOrmRateLimitStore(this.db as DataSource)
    store.init({ windowMs } as Options)
    const result = await store.increment(key)
    return result.totalHits <= max
  }

  async findOrgBySlug(slug: string): Promise<NoahEsOrgRow | null> {
    const org = await this.db.getRepository(Org).findOne({
      where: { slug, deactivatedAt: IsNull() },
    })
    return org == null ? null : toOrgRow(org)
  }

  async findOrgById(id: number): Promise<NoahEsOrgRow | null> {
    const org = await this.db.getRepository(Org).findOne({
      where: { id, deactivatedAt: IsNull() },
    })
    return org == null ? null : toOrgRow(org)
  }

  async findConnectionByOrgId(orgId: number, forUpdate = false): Promise<NoahEsConnection | null> {
    if (forUpdate) {
      return this.db
        .getRepository(NoahEsConnection)
        .createQueryBuilder('c')
        .setLock('pessimistic_write')
        .where('c.org_id = :orgId', { orgId })
        .andWhere('c.deactivated_at IS NULL')
        .getOne()
    }
    return this.db.getRepository(NoahEsConnection).findOne({
      where: { orgId, deactivatedAt: IsNull() },
    })
  }

  async findConnectionById(id: number, forUpdate = false): Promise<NoahEsConnection | null> {
    if (forUpdate) {
      return this.db
        .getRepository(NoahEsConnection)
        .createQueryBuilder('c')
        .setLock('pessimistic_write')
        .where('c.id = :id', { id })
        .andWhere('c.deactivated_at IS NULL')
        .getOne()
    }
    return this.db.getRepository(NoahEsConnection).findOne({
      where: { id, deactivatedAt: IsNull() },
    })
  }

  async saveConnection(row: NoahEsConnection): Promise<NoahEsConnection> {
    return this.db.getRepository(NoahEsConnection).save(row)
  }

  async findRequestByTokenHash(hash: Buffer): Promise<NoahEsAuthorizationRequest | null> {
    return this.db.getRepository(NoahEsAuthorizationRequest).findOne({
      where: { tokenHash: hash } as FindOptionsWhere<NoahEsAuthorizationRequest>,
    })
  }

  async claimTenant(connectionId: number, tenantId: string): Promise<boolean> {
    return this.transaction(async (tx) => {
      const row = await tx.findConnectionById(connectionId, true)
      if (row == null) {
        return false
      }
      if (row.claimedTenantId != null && row.claimedTenantId !== tenantId) {
        return false
      }
      row.claimedTenantId = tenantId
      await tx.saveConnection(row)
      return true
    })
  }

  async clearClaim(connectionId: number, tenantId: string): Promise<void> {
    await this.db.query(
      `UPDATE \`noah_es_connection\`
       SET \`claimed_tenant_id\` = NULL
       WHERE \`id\` = ? AND \`claimed_tenant_id\` = ?`,
      [connectionId, tenantId],
    )
  }

  async recordUnconnectedFailure(connectionId: number, tenantId: string): Promise<void> {
    await this.db.query(
      `UPDATE \`noah_es_connection\`
       SET \`last_failure_code\` = ?, \`claimed_tenant_id\` = NULL
       WHERE \`id\` = ? AND \`claimed_tenant_id\` = ? AND \`tenant_id\` IS NULL`,
      ['client_credentials_rejected', connectionId, tenantId],
    )
  }

  async findLatestRequest(connectionId: number): Promise<NoahEsAuthorizationRequest | null> {
    return this.db.getRepository(NoahEsAuthorizationRequest).findOne({
      where: { connectionId },
      order: { id: 'DESC' },
    })
  }

  async listSupersedableRequests(connectionId: number): Promise<NoahEsAuthorizationRequest[]> {
    const rows = await this.db.getRepository(NoahEsAuthorizationRequest).find({
      where: { connectionId },
    })
    return rows.filter((row) => isSupersedableTokenState(row.tokenState) && row.tokenHash != null)
  }

  async saveRequest(row: NoahEsAuthorizationRequest): Promise<NoahEsAuthorizationRequest> {
    return this.db.getRepository(NoahEsAuthorizationRequest).save(row)
  }

  async transaction<T>(fn: (store: NoahEsStore) => Promise<T>): Promise<T> {
    if (!('transaction' in this.db) || typeof this.db.transaction !== 'function') {
      return fn(this)
    }
    return this.db.transaction(async (manager) => fn(new TypeOrmNoahEsStore(manager)))
  }
}

function toOrgRow(org: Org): NoahEsOrgRow {
  return { id: org.id, slug: org.slug, name: org.name, type: org.type }
}
