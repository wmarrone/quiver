import { generateSlug } from '@quiver/types'
import type { NoahEsAuthorizationRequest } from '../../entities/NoahEsAuthorizationRequest'
import type { NoahEsConnection } from '../../entities/NoahEsConnection'
import { isSupersedableTokenState } from '../../services/noahEs/applyNoahEsTransition'
import type { NoahEsOrgRow, NoahEsStore } from '../../services/noahEs/noahEsStore'
import { digestsEqual } from '../../services/noahEs/tokenCrypto'

/**
 * In-memory NOAH ES store for unit tests. Rejects a second live connection for the same org.
 */
export class MemoryNoahEsStore implements NoahEsStore {
  readonly orgs: NoahEsOrgRow[] = []
  readonly connections: NoahEsConnection[] = []
  readonly requests: NoahEsAuthorizationRequest[] = []
  private seq = 1
  private readonly buckets = new Map<string, { hits: number; resetAt: number }>()

  async consumeRate(key: string, max: number, windowMs: number): Promise<boolean> {
    const now = Date.now()
    const bucket = this.buckets.get(key)
    if (bucket == null || bucket.resetAt <= now) {
      this.buckets.set(key, { hits: 1, resetAt: now + windowMs })
      return true
    }
    bucket.hits += 1
    return bucket.hits <= max
  }

  async findOrgBySlug(slug: string): Promise<NoahEsOrgRow | null> {
    return this.orgs.find((org) => org.slug === slug) ?? null
  }

  async findOrgById(id: number): Promise<NoahEsOrgRow | null> {
    return this.orgs.find((org) => org.id === id) ?? null
  }

  async findConnectionByOrgId(orgId: number): Promise<NoahEsConnection | null> {
    return this.connections.find((row) => row.orgId === orgId && row.deactivatedAt == null) ?? null
  }

  async findConnectionById(id: number): Promise<NoahEsConnection | null> {
    return this.connections.find((row) => row.id === id && row.deactivatedAt == null) ?? null
  }

  claimTenant(connectionId: number, tenantId: string): Promise<boolean> {
    const row = this.connections.find(
      (item) => item.id === connectionId && item.deactivatedAt == null,
    )
    if (row == null) {
      return Promise.resolve(false)
    }
    if (row.claimedTenantId != null && row.claimedTenantId !== tenantId) {
      return Promise.resolve(false)
    }
    row.claimedTenantId = tenantId
    return Promise.resolve(true)
  }

  clearClaim(connectionId: number, tenantId: string): Promise<void> {
    const row = this.connections.find(
      (item) => item.id === connectionId && item.deactivatedAt == null,
    )
    if (row != null && row.claimedTenantId === tenantId) {
      row.claimedTenantId = null
    }
    return Promise.resolve()
  }

  recordUnconnectedFailure(connectionId: number, tenantId: string): Promise<void> {
    const row = this.connections.find(
      (item) => item.id === connectionId && item.deactivatedAt == null,
    )
    if (row == null || row.tenantId != null || row.claimedTenantId !== tenantId) {
      return Promise.resolve()
    }
    row.lastFailureCode = 'client_credentials_rejected'
    row.claimedTenantId = null
    return Promise.resolve()
  }

  async saveConnection(row: NoahEsConnection): Promise<NoahEsConnection> {
    if (row.id == null) {
      const duplicate = this.connections.some(
        (existing) => existing.orgId === row.orgId && existing.deactivatedAt == null,
      )
      if (duplicate) {
        throw new Error('duplicate noah_es_connection org_id')
      }
      row.id = this.seq++
      if (!row.slug) row.slug = generateSlug()
      row.createdAt = row.createdAt ?? new Date()
      row.updatedAt = new Date()
      this.connections.push(row)
      return row
    }
    row.updatedAt = new Date()
    return row
  }

  async findRequestByTokenHash(hash: Buffer): Promise<NoahEsAuthorizationRequest | null> {
    return (
      this.requests.find((row) => row.tokenHash != null && digestsEqual(row.tokenHash, hash)) ??
      null
    )
  }

  async findLatestRequest(connectionId: number): Promise<NoahEsAuthorizationRequest | null> {
    const rows = this.requests.filter((row) => row.connectionId === connectionId)
    return rows.sort((a, b) => b.id - a.id)[0] ?? null
  }

  async listSupersedableRequests(connectionId: number): Promise<NoahEsAuthorizationRequest[]> {
    return this.requests.filter(
      (row) =>
        row.connectionId === connectionId &&
        isSupersedableTokenState(row.tokenState) &&
        row.tokenHash != null,
    )
  }

  async saveRequest(row: NoahEsAuthorizationRequest): Promise<NoahEsAuthorizationRequest> {
    if (row.id == null) {
      row.id = this.seq++
      if (!row.slug) row.slug = generateSlug()
      row.createdAt = row.createdAt ?? new Date()
      row.updatedAt = new Date()
      this.requests.push(row)
      return row
    }
    row.updatedAt = new Date()
    return row
  }

  async transaction<T>(fn: (store: NoahEsStore) => Promise<T>): Promise<T> {
    return fn(this)
  }
}
