import { In, IsNull, type DataSource, type EntityManager } from 'typeorm'
import {
  FEATURE_KEYS,
  ORG_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
  type FeatureKey,
} from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { UserFeatureAssignmentPractice } from '../../entities/UserFeatureAssignmentPractice'
import type { Principal } from '../../types/principal'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import { resolveOpsScope } from '../operational/resolveOpsScope'
import { personAssignmentDecision } from './networkAssignedCatalog'
import { resolveNetworkActivePracticeIds } from './resolveAssignedPractices'

type Db = DataSource | EntityManager

const PORTFOLIO_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const NETWORK_ORG_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
const SYSTEM_ACTOR_NAME = 'feature-assignment-pruner'

export type FeatureAssignmentPruneTrigger =
  | 'relationship_removed'
  | 'org_deactivated'
  | 'entered_practice_group'
  | 'org_type_changed'
  | 'membership_removed'

export type PrunedFeatureAssignmentAudit = {
  action: 'FEATURE_ASSIGNMENT_UPDATED' | 'FEATURE_ASSIGNMENT_REVOKED'
  userId: number
  /** Platform org ID for system-actor audit rows (falls back to networkOrgId only if absent). */
  actorOrgId: number
  networkOrgId: number
  details: Record<string, unknown>
}

async function findPlatformOrgId(db: Db): Promise<number | null> {
  const plat = await db.getRepository(Org).findOne({
    where: { type: PLATFORM_ORG_TYPE_CODE, deactivatedAt: IsNull() },
    select: ['id'],
    order: { id: 'ASC' },
  })
  return plat?.id ?? null
}

export type FeatureAssignmentPruneResult = {
  prunedPractices: number
  autoRevokedAssignments: number
  audits: PrunedFeatureAssignmentAudit[]
}

/** Upstream Networks and practice groups reaching `orgId`. */
async function upstreamRegularNetworkIds(db: Db, orgId: number): Promise<number[]> {
  const relRepo = db.getRepository(OrgRelationship)
  const orgRepo = db.getRepository(Org)
  const visited = new Set<number>([orgId])
  const queue: number[] = [orgId]
  const networkIds: number[] = []

  while (queue.length > 0) {
    const current = queue.shift()!
    const edges = await relRepo.find({
      where: [
        { targetOrgId: current, context: PORTFOLIO_CONTEXT_CODE, deactivatedAt: IsNull() },
        { targetOrgId: current, context: HOLDING_CONTEXT_CODE, deactivatedAt: IsNull() },
      ],
    })

    for (const edge of edges) {
      const nextId = edge.sourceOrgId
      if (visited.has(nextId)) continue
      visited.add(nextId)

      const next = await orgRepo.findOne({
        where: { id: nextId, deactivatedAt: IsNull() },
        select: ['id', 'type', 'isPracticeGroup'],
      })
      if (next == null) continue
      if (next.type === NETWORK_ORG_TYPE) {
        networkIds.push(next.id)
      }
      queue.push(next.id)
    }
  }

  return [...new Set(networkIds)]
}

async function loadSlugMap(
  db: Db,
  entity: typeof Org | typeof User,
  ids: readonly number[],
): Promise<Map<number, string>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return new Map()
  const rows = (await db.getRepository(entity).find({
    where: { id: In(unique) },
    select: ['id', 'slug'],
  })) as Array<{ id: number; slug: string }>
  return new Map(rows.map((r) => [r.id, r.slug]))
}

/**
 * Prunes stale `user_feature_assignment_practice` rows for active subset assignments
 * owned by a Network or practice group. When a subset assignment drops to zero
 * active practices, auto-revokes it (`revoked_via = 'system'`).
 */
export async function pruneFeatureAssignmentsForNetwork(
  db: Db,
  networkOrgId: number,
  trigger: FeatureAssignmentPruneTrigger,
): Promise<FeatureAssignmentPruneResult> {
  const result: FeatureAssignmentPruneResult = {
    prunedPractices: 0,
    autoRevokedAssignments: 0,
    audits: [],
  }

  const org = await db.getRepository(Org).findOne({
    where: { id: networkOrgId, deactivatedAt: IsNull() },
    select: ['id', 'slug', 'type', 'isPracticeGroup'],
  })
  if (org == null || org.type !== NETWORK_ORG_TYPE) {
    return result
  }

  const activeAssignments = await db.getRepository(UserFeatureAssignment).find({
    where: { orgId: networkOrgId, allPractices: false, revokedAt: IsNull() },
  })
  if (activeAssignments.length === 0) return result

  const assignmentIds = activeAssignments.map((a) => a.id)
  const practiceRows = await db.getRepository(UserFeatureAssignmentPractice).find({
    where: { assignmentId: In(assignmentIds) },
  })
  if (practiceRows.length === 0) return result

  const activePracticeIds = await resolveNetworkActivePracticeIds(db, networkOrgId)

  const rowsByAssignment = new Map<number, UserFeatureAssignmentPractice[]>()
  for (const row of practiceRows) {
    const list = rowsByAssignment.get(row.assignmentId)
    if (list != null) list.push(row)
    else rowsByAssignment.set(row.assignmentId, [row])
  }

  const [userSlugById, practiceSlugById, platformOrgId] = await Promise.all([
    loadSlugMap(
      db,
      User,
      activeAssignments.map((a) => a.userId),
    ),
    loadSlugMap(
      db,
      Org,
      practiceRows.map((p) => p.practiceOrgId),
    ),
    findPlatformOrgId(db),
  ])
  const actorOrgId = platformOrgId ?? org.id

  const now = new Date()
  for (const assignment of activeAssignments) {
    const rows = rowsByAssignment.get(assignment.id) ?? []
    const stale = rows.filter((r) => !activePracticeIds.has(r.practiceOrgId))
    if (stale.length === 0) continue

    const remaining = rows.filter((r) => activePracticeIds.has(r.practiceOrgId))
    await db.getRepository(UserFeatureAssignmentPractice).delete({
      id: In(stale.map((r) => r.id)),
    })
    result.prunedPractices += stale.length

    const beforePractices = rows
      .map((r) => practiceSlugById.get(r.practiceOrgId))
      .filter((s): s is string => s != null)
      .sort()
    const removedPracticeSlugs = stale
      .map((r) => practiceSlugById.get(r.practiceOrgId))
      .filter((s): s is string => s != null)
      .sort()
    const afterPractices = remaining
      .map((r) => practiceSlugById.get(r.practiceOrgId))
      .filter((s): s is string => s != null)
      .sort()
    const userSlug = userSlugById.get(assignment.userId) ?? ''

    if (remaining.length === 0) {
      assignment.revokedAt = now
      assignment.revokedByUserId = null
      assignment.revokedVia = 'system'
      await db.getRepository(UserFeatureAssignment).save(assignment)
      result.autoRevokedAssignments += 1
      result.audits.push({
        action: 'FEATURE_ASSIGNMENT_REVOKED',
        userId: assignment.userId,
        actorOrgId,
        networkOrgId: org.id,
        details: {
          systemActor: SYSTEM_ACTOR_NAME,
          assignmentSlug: assignment.slug,
          userSlug,
          networkSlug: org.slug,
          featureKey: assignment.featureKey,
          practices: [],
          beforePractices,
          afterPractices: [],
          removedPracticeSlugs,
          reasonCode: assignment.reasonCode,
          revokedVia: 'system',
          trigger,
        },
      })
    } else {
      result.audits.push({
        action: 'FEATURE_ASSIGNMENT_UPDATED',
        userId: assignment.userId,
        actorOrgId,
        networkOrgId: org.id,
        details: {
          systemActor: SYSTEM_ACTOR_NAME,
          assignmentSlug: assignment.slug,
          userSlug,
          networkSlug: org.slug,
          featureKey: assignment.featureKey,
          beforePractices,
          afterPractices,
          removedPracticeSlugs,
          channel: 'system',
          trigger,
        },
      })
    }
  }

  return result
}

/** Prune active feature assignments in every regular Network reaching `orgId`. */
export async function pruneFeatureAssignmentsReachedThrough(
  db: Db,
  orgId: number,
  opts: { includeSelf: boolean; trigger: FeatureAssignmentPruneTrigger },
): Promise<FeatureAssignmentPruneResult> {
  const networkIds = await upstreamRegularNetworkIds(db, orgId)
  if (opts.includeSelf) {
    const self = await db.getRepository(Org).findOne({
      where: { id: orgId, deactivatedAt: IsNull() },
      select: ['id', 'type', 'isPracticeGroup'],
    })
    if (
      self != null &&
      self.type === NETWORK_ORG_TYPE &&
      self.isPracticeGroup !== true &&
      !networkIds.includes(orgId)
    ) {
      networkIds.push(orgId)
    }
  }

  const totals: FeatureAssignmentPruneResult = {
    prunedPractices: 0,
    autoRevokedAssignments: 0,
    audits: [],
  }
  for (const networkOrgId of networkIds) {
    const part = await pruneFeatureAssignmentsForNetwork(db, networkOrgId, opts.trigger)
    totals.prunedPractices += part.prunedPractices
    totals.autoRevokedAssignments += part.autoRevokedAssignments
    totals.audits.push(...part.audits)
  }
  return totals
}

function isKnownFeatureKey(value: string): value is FeatureKey {
  return (FEATURE_KEYS as readonly string[]).includes(value)
}

/**
 * On an org-type or practice-group change, revoke rows the new hat cannot keep.
 * A key that no longer applies or no longer needs a person row is revoked.
 * A selected-practice row is revoked when the new hat assigns the whole organization,
 * so a limited person does not silently widen. Unknown stored keys are revoked.
 */
export async function reconcilePersonAssignmentsForOrgChange(
  db: Db,
  orgId: number,
  previous: { type: number; isPracticeGroup: boolean },
  next: { type: number; isPracticeGroup: boolean },
  trigger: FeatureAssignmentPruneTrigger,
): Promise<FeatureAssignmentPruneResult> {
  const loaded = await db.getRepository(UserFeatureAssignment).find({
    where: { orgId, revokedAt: IsNull() },
  })
  const active = loaded.filter((row) => {
    if (!isKnownFeatureKey(row.featureKey)) return true
    const before = personAssignmentDecision(row.featureKey, previous.type, previous.isPracticeGroup)
    const after = personAssignmentDecision(row.featureKey, next.type, next.isPracticeGroup)
    if (!after.applies || !after.required) return true
    if (
      before.scope === 'practice-list' &&
      after.scope === 'whole-organization' &&
      row.allPractices !== true
    ) {
      return true
    }
    return false
  })
  return revokeAssignmentRows(db, orgId, active, trigger)
}

/**
 * Auto-revoke all active feature assignments owned by `orgId`
 * (deactivation, or a membership-wide clear).
 */
export async function revokeActiveFeatureAssignmentsForOrg(
  db: Db,
  orgId: number,
  trigger: FeatureAssignmentPruneTrigger,
): Promise<FeatureAssignmentPruneResult> {
  const active = await db.getRepository(UserFeatureAssignment).find({
    where: { orgId, revokedAt: IsNull() },
  })
  return revokeAssignmentRows(db, orgId, active, trigger)
}

async function revokeAssignmentRows(
  db: Db,
  orgId: number,
  active: UserFeatureAssignment[],
  trigger: FeatureAssignmentPruneTrigger,
): Promise<FeatureAssignmentPruneResult> {
  if (active.length === 0) {
    return { prunedPractices: 0, autoRevokedAssignments: 0, audits: [] }
  }

  const [org, userSlugById, platformOrgId] = await Promise.all([
    db.getRepository(Org).findOne({ where: { id: orgId }, select: ['id', 'slug'] }),
    loadSlugMap(
      db,
      User,
      active.map((a) => a.userId),
    ),
    findPlatformOrgId(db),
  ])
  const networkSlug = org?.slug ?? ''
  const actorOrgId = platformOrgId ?? orgId

  const practiceRows = await db.getRepository(UserFeatureAssignmentPractice).find({
    where: { assignmentId: In(active.map((a) => a.id)) },
  })
  const practiceSlugById = await loadSlugMap(
    db,
    Org,
    practiceRows.map((p) => p.practiceOrgId),
  )
  const practicesByAssignment = new Map<number, string[]>()
  for (const pr of practiceRows) {
    const slug = practiceSlugById.get(pr.practiceOrgId)
    if (slug == null) continue
    const list = practicesByAssignment.get(pr.assignmentId) ?? []
    list.push(slug)
    practicesByAssignment.set(pr.assignmentId, list)
  }

  const now = new Date()
  const audits: PrunedFeatureAssignmentAudit[] = []
  for (const row of active) {
    row.revokedAt = now
    row.revokedByUserId = null
    row.revokedVia = 'system'
    await db.getRepository(UserFeatureAssignment).save(row)
    const practicesDetail: 'all' | string[] = row.allPractices
      ? 'all'
      : (practicesByAssignment.get(row.id) ?? []).sort()
    audits.push({
      action: 'FEATURE_ASSIGNMENT_REVOKED',
      userId: row.userId,
      actorOrgId,
      networkOrgId: orgId,
      details: {
        systemActor: SYSTEM_ACTOR_NAME,
        assignmentSlug: row.slug,
        userSlug: userSlugById.get(row.userId) ?? '',
        networkSlug,
        featureKey: row.featureKey,
        practices: practicesDetail,
        reasonCode: row.reasonCode,
        revokedVia: 'system',
        trigger,
      },
    })
  }

  return {
    prunedPractices: 0,
    autoRevokedAssignments: active.length,
    audits,
  }
}

/** Auto-revoke all active feature assignments for `(userId, orgId)` when a membership is removed. */
export async function revokeActiveFeatureAssignmentsForMembership(
  db: Db,
  userId: number,
  orgId: number,
  trigger: FeatureAssignmentPruneTrigger = 'membership_removed',
): Promise<FeatureAssignmentPruneResult> {
  const active = await db.getRepository(UserFeatureAssignment).find({
    where: { userId, orgId, revokedAt: IsNull() },
  })
  if (active.length === 0) {
    return { prunedPractices: 0, autoRevokedAssignments: 0, audits: [] }
  }

  const [org, user, practiceRows, platformOrgId] = await Promise.all([
    db.getRepository(Org).findOne({ where: { id: orgId }, select: ['id', 'slug'] }),
    db.getRepository(User).findOne({ where: { id: userId }, select: ['id', 'slug'] }),
    db.getRepository(UserFeatureAssignmentPractice).find({
      where: { assignmentId: In(active.map((a) => a.id)) },
    }),
    findPlatformOrgId(db),
  ])
  const actorOrgId = platformOrgId ?? orgId
  const practiceSlugById = await loadSlugMap(
    db,
    Org,
    practiceRows.map((p) => p.practiceOrgId),
  )
  const practicesByAssignment = new Map<number, string[]>()
  for (const pr of practiceRows) {
    const slug = practiceSlugById.get(pr.practiceOrgId)
    if (slug == null) continue
    const list = practicesByAssignment.get(pr.assignmentId) ?? []
    list.push(slug)
    practicesByAssignment.set(pr.assignmentId, list)
  }

  const now = new Date()
  const audits: PrunedFeatureAssignmentAudit[] = []
  for (const row of active) {
    row.revokedAt = now
    row.revokedByUserId = null
    row.revokedVia = 'system'
    await db.getRepository(UserFeatureAssignment).save(row)
    const practicesDetail: 'all' | string[] = row.allPractices
      ? 'all'
      : (practicesByAssignment.get(row.id) ?? []).sort()
    audits.push({
      action: 'FEATURE_ASSIGNMENT_REVOKED',
      userId,
      actorOrgId,
      networkOrgId: orgId,
      details: {
        systemActor: SYSTEM_ACTOR_NAME,
        assignmentSlug: row.slug,
        userSlug: user?.slug ?? '',
        networkSlug: org?.slug ?? '',
        featureKey: row.featureKey,
        practices: practicesDetail,
        reasonCode: row.reasonCode,
        revokedVia: 'system',
        trigger,
      },
    })
  }

  return {
    prunedPractices: 0,
    autoRevokedAssignments: active.length,
    audits,
  }
}

/**
 * Emits system-actor audit rows (`actorUserId: null`, `details.systemActor`) for
 * pruned or auto-revoked assignments (QVR-176 R2 / AC6).
 */
export async function emitPrunedFeatureAssignmentAudits(
  audit: AuditLogWriter | undefined,
  _principal: Principal | undefined,
  entries: readonly PrunedFeatureAssignmentAudit[],
): Promise<void> {
  if (audit == null || entries.length === 0) return
  for (const entry of entries) {
    await audit.log(
      {
        action: entry.action,
        resourceType: 'user',
        resourceId: entry.userId,
        actorUserId: null,
        actorOrgId: entry.actorOrgId,
        actingAsUserId: null,
        effectiveOrgId: entry.networkOrgId,
        details: {
          systemActor: SYSTEM_ACTOR_NAME,
          ...entry.details,
        },
      },
      null,
    )
  }
}

export type NarrowedFeatureAssignmentPreview = {
  assignmentSlug: string
  userSlug: string
  networkSlug: string
  featureKey: string
  removedPracticeSlugs: string[]
  remainingPracticeSlugs: string[]
}

export type RevokedFeatureAssignmentPreview = {
  assignmentSlug: string
  userSlug: string
  networkSlug: string
  featureKey: string
  removedPracticeSlugs: string[]
}

export type FeatureAssignmentRelationshipDeletePreview = {
  narrowedAssignments: NarrowedFeatureAssignmentPreview[]
  revokedAssignments: RevokedFeatureAssignmentPreview[]
}

/**
 * Read-only dry-run mirror of `pruneFeatureAssignmentsReachedThrough(db, rel.sourceOrgId, { includeSelf: true, trigger: 'relationship_removed' })`
 * assuming relationship edge `rel.id` has been deactivated.
 */
export async function previewFeatureAssignmentsPrunedByRelationshipRemoval(
  db: Db,
  rel: Pick<OrgRelationship, 'id' | 'sourceOrgId'>,
): Promise<FeatureAssignmentRelationshipDeletePreview> {
  const networkIds = await upstreamRegularNetworkIds(db, rel.sourceOrgId)
  const self = await db.getRepository(Org).findOne({
    where: { id: rel.sourceOrgId, deactivatedAt: IsNull() },
    select: ['id', 'type', 'isPracticeGroup'],
  })
  if (self != null && self.type === NETWORK_ORG_TYPE && !networkIds.includes(rel.sourceOrgId)) {
    networkIds.push(rel.sourceOrgId)
  }
  networkIds.sort((a, b) => a - b)

  const narrowedAssignments: NarrowedFeatureAssignmentPreview[] = []
  const revokedAssignments: RevokedFeatureAssignmentPreview[] = []
  if (networkIds.length === 0) {
    return { narrowedAssignments, revokedAssignments }
  }

  for (const networkOrgId of networkIds) {
    const org = await db.getRepository(Org).findOne({
      where: { id: networkOrgId, deactivatedAt: IsNull() },
      select: ['id', 'slug', 'type', 'isPracticeGroup'],
    })
    if (org == null || org.type !== NETWORK_ORG_TYPE) {
      continue
    }

    const activeAssignments = await db.getRepository(UserFeatureAssignment).find({
      where: { orgId: networkOrgId, allPractices: false, revokedAt: IsNull() },
      order: { id: 'ASC' },
    })
    if (activeAssignments.length === 0) continue

    const assignmentIds = activeAssignments.map((a) => a.id)
    const practiceRows = await db.getRepository(UserFeatureAssignmentPractice).find({
      where: { assignmentId: In(assignmentIds) },
    })
    if (practiceRows.length === 0) continue

    const nextScope = await resolveOpsScope(db, networkOrgId, { excludeRelationshipId: rel.id })
    const nextActivePracticeIds = new Set(nextScope?.practices.map((p) => p.id) ?? [])

    const rowsByAssignment = new Map<number, UserFeatureAssignmentPractice[]>()
    for (const row of practiceRows) {
      const list = rowsByAssignment.get(row.assignmentId)
      if (list != null) list.push(row)
      else rowsByAssignment.set(row.assignmentId, [row])
    }

    const [userSlugById, practiceSlugById] = await Promise.all([
      loadSlugMap(
        db,
        User,
        activeAssignments.map((a) => a.userId),
      ),
      loadSlugMap(
        db,
        Org,
        practiceRows.map((p) => p.practiceOrgId),
      ),
    ])

    for (const assignment of activeAssignments) {
      const rows = rowsByAssignment.get(assignment.id) ?? []
      const stale = rows.filter((r) => !nextActivePracticeIds.has(r.practiceOrgId))
      if (stale.length === 0) continue

      const remaining = rows.filter((r) => nextActivePracticeIds.has(r.practiceOrgId))
      const removedPracticeSlugs = stale
        .map((r) => practiceSlugById.get(r.practiceOrgId))
        .filter((s): s is string => s != null)
        .sort()
      const remainingPracticeSlugs = remaining
        .map((r) => practiceSlugById.get(r.practiceOrgId))
        .filter((s): s is string => s != null)
        .sort()
      const userSlug = userSlugById.get(assignment.userId) ?? ''

      if (remaining.length === 0) {
        revokedAssignments.push({
          assignmentSlug: assignment.slug,
          userSlug,
          networkSlug: org.slug,
          featureKey: assignment.featureKey,
          removedPracticeSlugs,
        })
      } else {
        narrowedAssignments.push({
          assignmentSlug: assignment.slug,
          userSlug,
          networkSlug: org.slug,
          featureKey: assignment.featureKey,
          removedPracticeSlugs,
          remainingPracticeSlugs,
        })
      }
    }
  }

  return { narrowedAssignments, revokedAssignments }
}
