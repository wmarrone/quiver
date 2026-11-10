import { In, IsNull, type EntityManager } from 'typeorm'
import { RELATIONSHIP_CONTEXT_BY_CODE } from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { pruneGroupMembershipsReachedThrough } from '../operational/groupMembershipCascade'

const NAMED_CONTEXT_KEYS = ['portfolio', 'holding', 'support_service', 'stakeholder'] as const

export type EdgeDeactivationCounts = Record<string, number>

function emptyEdgeCounts(): EdgeDeactivationCounts {
  return {
    portfolio: 0,
    holding: 0,
    support_service: 0,
    stakeholder: 0,
  }
}

/** Soft-delete every active edge that touches `orgId`. Counts only; no edge payload. */
export async function deactivateIncidentEdges(
  manager: EntityManager,
  orgId: number,
): Promise<EdgeDeactivationCounts> {
  const rows = await manager.getRepository(OrgRelationship).find({
    where: [
      { sourceOrgId: orgId, deactivatedAt: IsNull() },
      { targetOrgId: orgId, deactivatedAt: IsNull() },
    ],
    select: ['id', 'context'],
  })
  const counts = emptyEdgeCounts()
  for (const row of rows) {
    const key = RELATIONSHIP_CONTEXT_BY_CODE.get(row.context)?.key ?? String(row.context)
    counts[key] = (counts[key] ?? 0) + 1
  }
  if (rows.length > 0) {
    await manager
      .getRepository(OrgRelationship)
      .update({ id: In(rows.map((row) => row.id)) }, { deactivatedAt: new Date() })
  }
  for (const key of NAMED_CONTEXT_KEYS) {
    counts[key] = counts[key] ?? 0
  }
  return counts
}

/**
 * Deactivate an org, prune group memberships while incident edges are still
 * active, then soft-delete those edges. Reactivation does not reverse this.
 */
export async function runOrgDeactivation(
  manager: EntityManager,
  org: Org,
): Promise<{
  removedUnits: number
  removedLocations: number
  edgesDeactivated: EdgeDeactivationCounts
}> {
  org.deactivatedAt = new Date()
  await manager.getRepository(Org).save(org)
  const pruned = await pruneGroupMembershipsReachedThrough(manager, org.id, { includeSelf: false })
  const edgesDeactivated = await deactivateIncidentEdges(manager, org.id)
  return { ...pruned, edgesDeactivated }
}
