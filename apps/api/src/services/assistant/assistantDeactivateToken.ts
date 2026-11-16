import { createHash, randomBytes } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'

export const DEACTIVATE_TOKEN_TTL_MS = 300_000

const RECORD_TABLE: Readonly<Record<string, string>> = {
  location_tag: 'location_tag',
  contact: 'contact',
  vendor: 'vendor',
  equipment: 'equipment',
  vendor_contract: 'vendor_contract',
  ops_license: 'ops_license',
  document: 'document',
}

export type DeactivateClaimKind =
  | 'invalid_grant'
  | 'missing'
  | 'expired'
  | 'mismatch'
  | 'reused'
  | 'drift'
  | 'claimed'

export type DeactivateIssueResult = { kind: 'issued'; token: string } | { kind: 'invalid_grant' }

export type DeactivateClaimResult = { kind: DeactivateClaimKind }

export type DeactivateIssueInput = {
  userId: number
  grantId: number
  resource: string
  slug: string
  recordUpdatedAt: string
  actingOrgId: number
}

export type DeactivateClaimInput = {
  userId: number
  grantId: number
  token: string
  resource: string
  slug: string
  actingOrgId: number
}

/** Lookup key. The agent still receives the raw token. Another org finds nothing. */
export function deactivateTokenKey(token: string, actingOrgId: number): string {
  return createHash('sha256').update(`${token}:${actingOrgId}`).digest('hex')
}

type StoredToken = {
  userId: number
  grantId: number
  resource: string
  slug: string
  recordUpdatedAt: string
  expiresAt: Date
  claimedAt: Date | null
}

export type DeactivateRecordReader = {
  updatedAtIso(resource: string, slug: string): Promise<string | null>
}

/** Missing, fractional, or non-positive grant ids never touch the table. */
export function validDeactivateGrantId(grantId: number): boolean {
  return Number.isInteger(grantId) && grantId > 0
}

/**
 * Expired before mismatch, so a stale row is not a reuse. Drift and a clean
 * claim spend the token. Every other refusal leaves `claimedAt` null.
 */
export function classifyDeactivateClaim(
  row: StoredToken | null,
  input: DeactivateClaimInput,
  now: Date,
  liveUpdatedAt: string | null,
): { kind: Exclude<DeactivateClaimKind, 'invalid_grant'>; spend: boolean } {
  if (row == null) return { kind: 'missing', spend: false }
  if (row.expiresAt.getTime() <= now.getTime()) return { kind: 'expired', spend: false }
  if (
    row.userId !== input.userId ||
    row.grantId !== input.grantId ||
    row.resource !== input.resource ||
    row.slug !== input.slug
  ) {
    return { kind: 'mismatch', spend: false }
  }
  if (row.claimedAt != null) return { kind: 'reused', spend: false }
  if (liveUpdatedAt !== row.recordUpdatedAt) return { kind: 'drift', spend: true }
  return { kind: 'claimed', spend: true }
}

export function newDeactivateToken(): string {
  return randomBytes(32).toString('hex')
}

export type AssistantDeactivateTokenStore = {
  issue(input: DeactivateIssueInput): Promise<DeactivateIssueResult>
  claim(input: DeactivateClaimInput): Promise<DeactivateClaimResult>
}

type MemoryRow = StoredToken & { token: string; createdAt: Date }

export class MemoryDeactivateToken implements AssistantDeactivateTokenStore {
  private readonly rows = new Map<string, MemoryRow>()
  private tail: Promise<void> = Promise.resolve()

  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly records: DeactivateRecordReader = {
      updatedAtIso: async () => null,
    },
  ) {}

  issue(input: DeactivateIssueInput): Promise<DeactivateIssueResult> {
    return this.enqueue(() => this.issueNow(input))
  }

  claim(input: DeactivateClaimInput): Promise<DeactivateClaimResult> {
    return this.enqueue(() => this.claimNow(input))
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.tail.then(run, run)
    this.tail = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  private async issueNow(input: DeactivateIssueInput): Promise<DeactivateIssueResult> {
    if (!validDeactivateGrantId(input.grantId)) return { kind: 'invalid_grant' }
    const now = this.now()
    for (const [token, row] of this.rows) {
      if (row.userId === input.userId && row.expiresAt.getTime() < now.getTime()) {
        this.rows.delete(token)
      }
    }
    const token = newDeactivateToken()
    const key = deactivateTokenKey(token, input.actingOrgId)
    this.rows.set(key, {
      token: key,
      userId: input.userId,
      grantId: input.grantId,
      resource: input.resource,
      slug: input.slug,
      recordUpdatedAt: input.recordUpdatedAt,
      expiresAt: new Date(now.getTime() + DEACTIVATE_TOKEN_TTL_MS),
      claimedAt: null,
      createdAt: now,
    })
    return { kind: 'issued', token }
  }

  private async claimNow(input: DeactivateClaimInput): Promise<DeactivateClaimResult> {
    if (!validDeactivateGrantId(input.grantId)) return { kind: 'invalid_grant' }
    const now = this.now()
    const row = this.rows.get(deactivateTokenKey(input.token, input.actingOrgId)) ?? null
    const live =
      row != null && RECORD_TABLE[row.resource] != null
        ? await this.records.updatedAtIso(row.resource, row.slug)
        : null
    const decision = classifyDeactivateClaim(row, input, now, live)
    if (decision.spend && row != null) row.claimedAt = now
    return { kind: decision.kind }
  }
}

function asDate(value: unknown): Date {
  if (value instanceof Date) return value
  return new Date(String(value))
}

export function updatedAtIsoFromDb(value: unknown): string | null {
  if (value == null) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value !== 'string' || value.length === 0) return null
  const normalized = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`
  const parsed = new Date(normalized)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

type TokenQueryRow = {
  userId: number
  grantId: number
  resource: string
  slug: string
  recordUpdatedAt: string
  expiresAt: Date | string
  claimedAt: Date | string | null
}

export class TypeOrmDeactivateToken implements AssistantDeactivateTokenStore {
  constructor(
    private readonly dataSource: DataSource,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async issue(input: DeactivateIssueInput): Promise<DeactivateIssueResult> {
    if (!validDeactivateGrantId(input.grantId)) return { kind: 'invalid_grant' }
    const now = this.now()
    const token = newDeactivateToken()
    const key = deactivateTokenKey(token, input.actingOrgId)
    const expiresAt = new Date(now.getTime() + DEACTIVATE_TOKEN_TTL_MS)
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `DELETE FROM \`assistant_deactivate_token\`
         WHERE \`user_id\` = ? AND \`expires_at\` < ?`,
        [input.userId, now],
      )
      await manager.query(
        `INSERT INTO \`assistant_deactivate_token\`
         (\`token\`, \`user_id\`, \`grant_id\`, \`resource\`, \`slug\`, \`record_updated_at\`, \`expires_at\`, \`claimed_at\`, \`created_at\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        [
          key,
          input.userId,
          input.grantId,
          input.resource,
          input.slug,
          input.recordUpdatedAt,
          expiresAt,
          now,
        ],
      )
    })
    return { kind: 'issued', token }
  }

  async claim(input: DeactivateClaimInput): Promise<DeactivateClaimResult> {
    if (!validDeactivateGrantId(input.grantId)) return { kind: 'invalid_grant' }
    return this.dataSource.transaction((manager) => this.claimIn(manager, input))
  }

  private async claimIn(
    manager: EntityManager,
    input: DeactivateClaimInput,
  ): Promise<DeactivateClaimResult> {
    const now = this.now()
    const rows = (await manager.query(
      `SELECT \`user_id\` AS userId, \`grant_id\` AS grantId, \`resource\`, \`slug\`,
              \`record_updated_at\` AS recordUpdatedAt, \`expires_at\` AS expiresAt,
              \`claimed_at\` AS claimedAt
       FROM \`assistant_deactivate_token\`
       WHERE \`token\` = ?
       FOR UPDATE`,
      [deactivateTokenKey(input.token, input.actingOrgId)],
    )) as TokenQueryRow[]
    const raw = rows[0]
    const row = raw == null ? null : toStored(raw)
    const live = row == null ? null : await readLiveUpdatedAt(manager, row.resource, row.slug)
    const decision = classifyDeactivateClaim(row, input, now, live)
    if (decision.spend) {
      await manager.query(
        `UPDATE \`assistant_deactivate_token\`
         SET \`claimed_at\` = ?
         WHERE \`token\` = ? AND \`claimed_at\` IS NULL`,
        [now, deactivateTokenKey(input.token, input.actingOrgId)],
      )
    }
    return { kind: decision.kind }
  }
}

function toStored(raw: TokenQueryRow): StoredToken {
  return {
    userId: Number(raw.userId),
    grantId: Number(raw.grantId),
    resource: raw.resource,
    slug: raw.slug,
    recordUpdatedAt: raw.recordUpdatedAt,
    expiresAt: asDate(raw.expiresAt),
    claimedAt: raw.claimedAt == null ? null : asDate(raw.claimedAt),
  }
}

async function readLiveUpdatedAt(
  manager: EntityManager,
  resource: string,
  slug: string,
): Promise<string | null> {
  const table = RECORD_TABLE[resource]
  if (table == null) return null
  const rows = (await manager.query(
    `SELECT \`updated_at\` AS updatedAt FROM \`${table}\` WHERE \`slug\` = ? LIMIT 1`,
    [slug],
  )) as { updatedAt: unknown }[]
  return updatedAtIsoFromDb(rows[0]?.updatedAt)
}
