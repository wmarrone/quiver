import { createHash } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import {
  DEACTIVATE_TOKEN_TTL_MS,
  deactivateTokenKey,
  newDeactivateToken,
  validDeactivateGrantId,
  type DeactivateClaimKind,
} from './assistantDeactivateToken'

export type ConfirmIssueInput = {
  userId: number
  grantId: number
  actingOrgId: number
  /** Confirm kind name, stored in `assistant_deactivate_token.resource`. */
  kind: string
  /** Target slug (`'defaults'` for global defaults, plan ruling 5). */
  targetSlug: string
  /** SHA-256 hex digest of live state at preview time. */
  stateFingerprint: string
  /** SHA-256 hex digest of canonical apply payload at preview time. */
  payloadHash: string
}

export type ConfirmIssueResult = { kind: 'issued'; token: string } | { kind: 'invalid_grant' }

export type ConfirmClaimInput = {
  userId: number
  grantId: number
  actingOrgId: number
  token: string
  kind: string
  targetSlug: string
  payloadHash: string
  /**
   * Computes the current live state fingerprint inside the claim transaction (`FOR UPDATE`).
   * Returning null signals the target no longer exists -> drift.
   */
  computeLiveFingerprint: (em?: EntityManager) => Promise<string | null>
}

export type ConfirmClaimResult =
  | { kind: 'claimed'; stateFingerprint: string; payloadHash: string }
  | { kind: Exclude<DeactivateClaimKind, 'claimed'> }

/** Deterministic canonical JSON SHA-256 hex hash for state fingerprints and payload hashes. */
export function canonicalSha256(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(',')}}`
}

type StoredConfirmRow = {
  userId: number
  grantId: number
  resource: string
  slug: string
  stateFingerprint: string | null
  payloadHash: string | null
  expiresAt: Date
  claimedAt: Date | null
}

/**
 * Classifies a confirm-token claim using the same ordering as `classifyDeactivateClaim`:
 * missing -> expired -> mismatch (user/grant/kind/slug) -> reused -> payload/state drift (spends) -> claimed (spends).
 */
export function classifyConfirmClaim(
  row: StoredConfirmRow | null,
  input: Pick<ConfirmClaimInput, 'userId' | 'grantId' | 'kind' | 'targetSlug' | 'payloadHash'>,
  now: Date,
  liveFingerprint: string | null,
): { kind: Exclude<DeactivateClaimKind, 'invalid_grant'>; spend: boolean } {
  if (row == null) return { kind: 'missing', spend: false }
  if (row.expiresAt.getTime() <= now.getTime()) return { kind: 'expired', spend: false }
  if (
    row.userId !== input.userId ||
    row.grantId !== input.grantId ||
    row.resource !== input.kind ||
    row.slug !== input.targetSlug
  ) {
    return { kind: 'mismatch', spend: false }
  }
  if (row.claimedAt != null) return { kind: 'reused', spend: false }
  if (row.payloadHash == null || row.payloadHash !== input.payloadHash) {
    return { kind: 'drift', spend: true }
  }
  if (row.stateFingerprint == null || liveFingerprint !== row.stateFingerprint) {
    return { kind: 'drift', spend: true }
  }
  return { kind: 'claimed', spend: true }
}

export type AssistantConfirmTokenStore = {
  issue(input: ConfirmIssueInput): Promise<ConfirmIssueResult>
  claim(input: ConfirmClaimInput): Promise<ConfirmClaimResult>
}

export class MemoryConfirmTokenStore implements AssistantConfirmTokenStore {
  private readonly rows = new Map<string, StoredConfirmRow>()
  private tail: Promise<void> = Promise.resolve()

  constructor(private readonly now: () => Date = () => new Date()) {}

  issue(input: ConfirmIssueInput): Promise<ConfirmIssueResult> {
    return this.enqueue(async () => {
      if (!validDeactivateGrantId(input.grantId)) return { kind: 'invalid_grant' }
      const now = this.now()
      for (const [k, row] of this.rows) {
        if (row.userId === input.userId && row.expiresAt.getTime() < now.getTime()) {
          this.rows.delete(k)
        }
      }
      const token = newDeactivateToken()
      const key = deactivateTokenKey(token, input.actingOrgId)
      this.rows.set(key, {
        userId: input.userId,
        grantId: input.grantId,
        resource: input.kind,
        slug: input.targetSlug,
        stateFingerprint: input.stateFingerprint,
        payloadHash: input.payloadHash,
        expiresAt: new Date(now.getTime() + DEACTIVATE_TOKEN_TTL_MS),
        claimedAt: null,
      })
      return { kind: 'issued', token }
    })
  }

  claim(input: ConfirmClaimInput): Promise<ConfirmClaimResult> {
    return this.enqueue(async () => {
      if (!validDeactivateGrantId(input.grantId)) return { kind: 'invalid_grant' }
      const now = this.now()
      const key = deactivateTokenKey(input.token, input.actingOrgId)
      const row = this.rows.get(key) ?? null
      const liveFingerprint =
        row != null &&
        row.expiresAt.getTime() > now.getTime() &&
        row.userId === input.userId &&
        row.grantId === input.grantId &&
        row.resource === input.kind &&
        row.slug === input.targetSlug &&
        row.claimedAt == null
          ? await input.computeLiveFingerprint(undefined)
          : null
      const decision = classifyConfirmClaim(row, input, now, liveFingerprint)
      if (decision.spend && row != null) row.claimedAt = now
      if (decision.kind === 'claimed' && row != null) {
        return {
          kind: 'claimed',
          stateFingerprint: row.stateFingerprint!,
          payloadHash: row.payloadHash!,
        }
      }
      return { kind: decision.kind === 'claimed' ? 'missing' : decision.kind }
    })
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.tail.then(run, run)
    this.tail = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }
}

type ConfirmQueryRow = {
  userId: number
  grantId: number
  resource: string
  slug: string
  stateFingerprint: string | null
  payloadHash: string | null
  expiresAt: Date | string
  claimedAt: Date | string | null
}

function asDate(value: unknown): Date {
  if (value instanceof Date) return value
  return new Date(String(value))
}

export class TypeOrmConfirmTokenStore implements AssistantConfirmTokenStore {
  constructor(
    private readonly dataSource: DataSource,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async issue(input: ConfirmIssueInput): Promise<ConfirmIssueResult> {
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
         (\`token\`, \`user_id\`, \`grant_id\`, \`resource\`, \`slug\`, \`record_updated_at\`, \`state_fingerprint\`, \`payload_hash\`, \`expires_at\`, \`claimed_at\`, \`created_at\`)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, ?)`,
        [
          key,
          input.userId,
          input.grantId,
          input.kind,
          input.targetSlug,
          input.stateFingerprint,
          input.payloadHash,
          expiresAt,
          now,
        ],
      )
    })
    return { kind: 'issued', token }
  }

  async claim(input: ConfirmClaimInput): Promise<ConfirmClaimResult> {
    if (!validDeactivateGrantId(input.grantId)) return { kind: 'invalid_grant' }
    return this.dataSource.transaction(async (manager) => {
      const now = this.now()
      const key = deactivateTokenKey(input.token, input.actingOrgId)
      const rows = (await manager.query(
        `SELECT \`user_id\` AS userId, \`grant_id\` AS grantId, \`resource\`, \`slug\`,
                \`state_fingerprint\` AS stateFingerprint, \`payload_hash\` AS payloadHash,
                \`expires_at\` AS expiresAt, \`claimed_at\` AS claimedAt
         FROM \`assistant_deactivate_token\`
         WHERE \`token\` = ?
         FOR UPDATE`,
        [key],
      )) as ConfirmQueryRow[]
      const raw = rows[0]
      const row: StoredConfirmRow | null =
        raw == null
          ? null
          : {
              userId: Number(raw.userId),
              grantId: Number(raw.grantId),
              resource: raw.resource,
              slug: raw.slug,
              stateFingerprint: raw.stateFingerprint ?? null,
              payloadHash: raw.payloadHash ?? null,
              expiresAt: asDate(raw.expiresAt),
              claimedAt: raw.claimedAt == null ? null : asDate(raw.claimedAt),
            }
      const needsLive =
        row != null &&
        row.expiresAt.getTime() > now.getTime() &&
        row.userId === input.userId &&
        row.grantId === input.grantId &&
        row.resource === input.kind &&
        row.slug === input.targetSlug &&
        row.claimedAt == null
      const liveFingerprint = needsLive ? await input.computeLiveFingerprint(manager) : null
      const decision = classifyConfirmClaim(row, input, now, liveFingerprint)
      if (decision.spend) {
        await manager.query(
          `UPDATE \`assistant_deactivate_token\`
           SET \`claimed_at\` = ?
           WHERE \`token\` = ? AND \`claimed_at\` IS NULL`,
          [now, key],
        )
      }
      if (decision.kind === 'claimed' && row != null) {
        return {
          kind: 'claimed',
          stateFingerprint: row.stateFingerprint!,
          payloadHash: row.payloadHash!,
        }
      }
      return { kind: decision.kind === 'claimed' ? 'missing' : decision.kind }
    })
  }
}
