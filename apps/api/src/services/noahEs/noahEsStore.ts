import { IsNull, type DataSource, type EntityManager, type FindOptionsWhere } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { NoahEsAuthorizationRequest } from '../../entities/NoahEsAuthorizationRequest'
import { NoahEsConnection } from '../../entities/NoahEsConnection'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { TypeOrmRateLimitStore } from '../rateLimit/TypeOrmRateLimitStore'
import { isSupersedableTokenState } from './applyNoahEsTransition'
import type { Options } from 'express-rate-limit'

export const NOAH_ES_FEATURE_KEY = 'integrations.noah_es'
export const NOAH_ES_PUBLIC_WINDOW_MS = 15 * 60 * 1000
export const NOAH_ES_PUBLIC_IP_MAX = 30
export const NOAH_ES_PUBLIC_TOKEN_MAX = 10
export const NOAH_ES_MINT_WINDOW_MS = 60 * 60 * 1000
export const NOAH_ES_MINT_MAX = 10

export type NoahEsOrgRow = {
  id: number
  slug: string
  name: string
  type: number
}

export interface NoahEsStore {
  isEnabled(): Promise<boolean>
  consumeRate(key: string, max: number, windowMs: number): Promise<boolean>
  findOrgBySlug(slug: string): Promise<NoahEsOrgRow | null>
  findOrgById(id: number): Promise<NoahEsOrgRow | null>
  findConnectionByOrgId(orgId: number, forUpdate?: boolean): Promise<NoahEsConnection | null>
  findConnectionById(id: number): Promise<NoahEsConnection | null>
  saveConnection(row: NoahEsConnection): Promise<NoahEsConnection>
  findRequestByTokenHash(hash: Buffer): Promise<NoahEsAuthorizationRequest | null>
  findRequestByOidcStateHash(hash: Buffer): Promise<NoahEsAuthorizationRequest | null>
  findLatestRequest(connectionId: number): Promise<NoahEsAuthorizationRequest | null>
  listSupersedableRequests(connectionId: number): Promise<NoahEsAuthorizationRequest[]>
  saveRequest(row: NoahEsAuthorizationRequest): Promise<NoahEsAuthorizationRequest>
  transaction<T>(fn: (store: NoahEsStore) => Promise<T>): Promise<T>
}

type Db = DataSource | EntityManager

export class TypeOrmNoahEsStore implements NoahEsStore {
  constructor(private readonly db: Db) {}

  async isEnabled(): Promise<boolean> {
    return platformNoahEsGrantEnabled(this.db)
  }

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

  async findConnectionById(id: number): Promise<NoahEsConnection | null> {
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

  async findRequestByOidcStateHash(hash: Buffer): Promise<NoahEsAuthorizationRequest | null> {
    return this.db.getRepository(NoahEsAuthorizationRequest).findOne({
      where: { oidcStateHash: hash } as FindOptionsWhere<NoahEsAuthorizationRequest>,
    })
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

export async function platformNoahEsGrantEnabled(db: Db): Promise<boolean> {
  const platform = await db.getRepository(Org).findOne({
    where: { type: PLATFORM_ORG_TYPE_CODE, deactivatedAt: IsNull() },
  })
  if (platform == null || platform.type !== PLATFORM_ORG_TYPE_CODE) {
    return false
  }
  const grant = await db.getRepository(OrgFeatureGrant).findOne({
    where: {
      orgId: platform.id,
      roleKey: 'platform_admin',
      featureKey: NOAH_ES_FEATURE_KEY,
      enabled: true,
    },
  })
  return grant != null && grant.enabled === true
}

function toOrgRow(org: Org): NoahEsOrgRow {
  return { id: org.id, slug: org.slug, name: org.name, type: org.type }
}
