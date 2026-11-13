import type { DataSource } from 'typeorm'
import { In, IsNull } from 'typeorm'
import {
  DEFAULT_ASSIGNMENT_DEADLINE_DAYS,
  DEFAULT_KIOSK_GRANT_MAX_USES,
  DEFAULT_KIOSK_IDLE_MS,
  DEFAULT_MAGIC_LINK_MAX_USES,
  type WorkflowVerificationPolicy,
} from '@quiver/types'
import { getGuestKioskGrantTtlMs } from '../../config/env'
import { WorkflowAccessGrant } from '../../entities/WorkflowAccessGrant'
import { WorkflowAssignment } from '../../entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../entities/WorkflowAssignmentItem'
import { WorkflowDefinition } from '../../entities/WorkflowDefinition'
import { WorkflowResponse } from '../../entities/WorkflowResponse'
import { generateAccessToken, hashAccessToken } from './tokenUtils'

export type GrantLookupResult =
  | { ok: true; grant: WorkflowAccessGrant; assignment: WorkflowAssignment }
  | { ok: false }

export async function findGrantByRawToken(
  dataSource: DataSource,
  rawToken: string,
): Promise<GrantLookupResult> {
  const tokenHash = hashAccessToken(rawToken)
  const grant = await dataSource.getRepository(WorkflowAccessGrant).findOne({
    where: { tokenHash },
    relations: { workflowAssignment: true },
  })
  if (grant == null) return { ok: false }
  const assignment = grant.workflowAssignment
  if (assignment == null || assignment.deactivatedAt != null) return { ok: false }
  const now = new Date()
  if (grant.revokedAt != null || grant.expiresAt <= now) return { ok: false }
  if (grant.useCount >= grant.maxUses) return { ok: false }
  if (assignment.expiresAt <= now && assignment.status !== 'completed') return { ok: false }
  if (assignment.status === 'revoked') return { ok: false }
  return { ok: true, grant, assignment }
}

/**
 * Atomically increment use_count when still under max_uses and not revoked/expired.
 * Returns false when the conditional update matches zero rows (race / exhausted).
 */
export async function tryIncrementGrantUse(
  dataSource: DataSource,
  grantId: number,
  lastUsedIp: string | null,
): Promise<boolean> {
  const result: unknown = await dataSource.query(
    `UPDATE \`workflow_access_grant\`
     SET \`use_count\` = \`use_count\` + 1,
         \`last_used_at\` = UTC_TIMESTAMP(3),
         \`last_used_ip\` = ?
     WHERE \`id\` = ?
       AND \`use_count\` < \`max_uses\`
       AND \`revoked_at\` IS NULL
       AND \`expires_at\` > UTC_TIMESTAMP(3)`,
    [lastUsedIp, grantId],
  )
  const header =
    typeof result === 'object' && result != null && !Array.isArray(result)
      ? (result as { affectedRows?: number })
      : Array.isArray(result) && typeof result[0] === 'object' && result[0] != null
        ? (result[0] as { affectedRows?: number })
        : null
  return Number(header?.affectedRows ?? 0) > 0
}

export function defaultAssignmentExpiresAt(from: Date = new Date()): Date {
  return new Date(from.getTime() + DEFAULT_ASSIGNMENT_DEADLINE_DAYS * 24 * 60 * 60 * 1000)
}

export function verificationRequiredForPolicy(policy: WorkflowVerificationPolicy): boolean {
  return policy !== 'none'
}

export async function createMagicLinkGrant(
  dataSource: DataSource,
  opts: {
    assignmentId: number
    issuedByUserId: number
    expiresAt: Date
    verificationRequired: boolean
    maxUses?: number
  },
): Promise<{ grant: WorkflowAccessGrant; rawToken: string }> {
  const rawToken = generateAccessToken()
  const grant = dataSource.getRepository(WorkflowAccessGrant).create({
    workflowAssignmentId: opts.assignmentId,
    grantType: 'magic_link',
    tokenHash: hashAccessToken(rawToken),
    issuedByUserId: opts.issuedByUserId,
    verificationRequired: opts.verificationRequired,
    maxUses: opts.maxUses ?? DEFAULT_MAGIC_LINK_MAX_USES,
    useCount: 0,
    expiresAt: opts.expiresAt,
    revokedAt: null,
    lastUsedAt: null,
    lastUsedIp: null,
  })
  await dataSource.getRepository(WorkflowAccessGrant).save(grant)
  return { grant, rawToken }
}

export async function createKioskGrant(
  dataSource: DataSource,
  opts: {
    assignmentId: number
    issuedByUserId: number
    verificationRequired?: boolean
  },
): Promise<{ grant: WorkflowAccessGrant; rawToken: string }> {
  const rawToken = generateAccessToken()
  const expiresAt = new Date(Date.now() + getGuestKioskGrantTtlMs())
  const grant = dataSource.getRepository(WorkflowAccessGrant).create({
    workflowAssignmentId: opts.assignmentId,
    grantType: 'kiosk',
    tokenHash: hashAccessToken(rawToken),
    issuedByUserId: opts.issuedByUserId,
    verificationRequired: opts.verificationRequired ?? false,
    maxUses: DEFAULT_KIOSK_GRANT_MAX_USES,
    useCount: 0,
    expiresAt,
    revokedAt: null,
    lastUsedAt: null,
    lastUsedIp: null,
  })
  await dataSource.getRepository(WorkflowAccessGrant).save(grant)
  return { grant, rawToken }
}

export async function revokeActiveGrantsForAssignment(
  dataSource: DataSource,
  assignmentId: number,
): Promise<number[]> {
  const repo = dataSource.getRepository(WorkflowAccessGrant)
  const active = await repo.find({
    where: { workflowAssignmentId: assignmentId, revokedAt: IsNull() },
  })
  const now = new Date()
  const ids: number[] = []
  for (const g of active) {
    g.revokedAt = now
    await repo.save(g)
    ids.push(g.id)
  }
  return ids
}

/**
 * Five minutes from `now`, and not past creation plus the four-hour cap.
 *
 * `created_at` is MySQL `CURRENT_TIMESTAMP`, stored in the session time zone.
 * TypeORM reads that datetime as UTC, so the instant is short by the session
 * offset. `UTC_TIMESTAMP - NOW` is that offset, and it is zero when the
 * server clock is UTC.
 */
export async function nextKioskExpiresAt(
  dataSource: DataSource,
  createdAt: Date,
  now = new Date(),
): Promise<Date> {
  const rows = (await dataSource.query(
    'SELECT TIMESTAMPDIFF(MICROSECOND, NOW(3), UTC_TIMESTAMP(3)) AS skew_us',
  )) as Array<{ skew_us: number | string | null }>
  const skewMs = Number(rows[0]?.skew_us ?? 0) / 1000
  const cap = createdAt.getTime() + skewMs + getGuestKioskGrantTtlMs()
  const idle = now.getTime() + DEFAULT_KIOSK_IDLE_MS
  return new Date(Math.min(idle, cap))
}

export async function expireGrant(dataSource: DataSource, grantId: number): Promise<void> {
  const repo = dataSource.getRepository(WorkflowAccessGrant)
  const grant = await repo.findOne({ where: { id: grantId } })
  if (grant == null || grant.revokedAt != null) return
  grant.revokedAt = new Date()
  await repo.save(grant)
}

/** Idempotent: expire non-revoked grants past their deadline. Returns expired grant ids. */
export async function expireLapsedGrantsForAssignment(
  dataSource: DataSource,
  assignmentId: number,
): Promise<number[]> {
  const repo = dataSource.getRepository(WorkflowAccessGrant)
  const now = new Date()
  const active = await repo.find({
    where: { workflowAssignmentId: assignmentId, revokedAt: IsNull() },
  })
  const expiredIds: number[] = []
  for (const g of active) {
    if (g.expiresAt <= now) {
      g.revokedAt = now
      await repo.save(g)
      expiredIds.push(g.id)
    }
  }
  return expiredIds
}

export async function loadAssignmentItemsWithDefinitions(
  dataSource: DataSource,
  assignmentId: number,
): Promise<
  Array<{
    item: WorkflowAssignmentItem
    definition: WorkflowDefinition
    response: WorkflowResponse | null
  }>
> {
  const items = await dataSource.getRepository(WorkflowAssignmentItem).find({
    where: { workflowAssignmentId: assignmentId },
    order: { sequence: 'ASC', id: 'ASC' },
  })
  if (items.length === 0) return []
  const defIds = [...new Set(items.map((i) => i.workflowDefinitionId))]
  const defs = await dataSource.getRepository(WorkflowDefinition).find({
    where: { id: In(defIds) },
  })
  const defById = new Map(defs.map((d) => [d.id, d]))
  const itemIds = items.map((i) => i.id)
  const responses = await dataSource.getRepository(WorkflowResponse).find({
    where: { workflowAssignmentItemId: In(itemIds) },
  })
  const respByItem = new Map(responses.map((r) => [r.workflowAssignmentItemId, r]))
  return items.map((item) => ({
    item,
    definition: defById.get(item.workflowDefinitionId)!,
    response: respByItem.get(item.id) ?? null,
  }))
}

export function assignmentHasPhiItems(rows: Array<{ definition: WorkflowDefinition }>): boolean {
  return rows.some((r) => r.definition.isPhi)
}

export async function checkPacketCompletion(
  dataSource: DataSource,
  assignmentId: number,
): Promise<boolean> {
  const items = await dataSource.getRepository(WorkflowAssignmentItem).find({
    where: { workflowAssignmentId: assignmentId },
  })
  const required = items.filter((i) => i.isRequired)
  if (required.length === 0) return false
  return required.every((i) => i.status === 'submitted')
}

export async function markAssignmentCompleted(
  dataSource: DataSource,
  assignmentId: number,
): Promise<void> {
  const repo = dataSource.getRepository(WorkflowAssignment)
  const a = await repo.findOne({ where: { id: assignmentId } })
  if (a == null) return
  a.status = 'completed'
  a.completedAt = new Date()
  await repo.save(a)
}
