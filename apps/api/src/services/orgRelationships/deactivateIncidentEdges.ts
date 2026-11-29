import type { EntityManager } from 'typeorm'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import {
  SUPPORT_SERVICE_CONTEXT_CODE,
  SUPPORT_SERVICE_ORG_TYPE_CODE,
  loadActiveOutgoingSupportServiceEdges,
  orgHasEnabledClinicalFeatures,
} from '../featureAccess/supportServiceClinicalBa'
import { pruneGroupMembershipsReachedThrough } from '../operational/groupMembershipCascade'
import {
  pruneFeatureAssignmentsReachedThrough,
  revokeActiveFeatureAssignmentsForOrg,
  type PrunedFeatureAssignmentAudit,
} from '../featureAccess/pruneFeatureAssignments'
import {
  addEdgeDeactivationCount,
  emptyEdgeDeactivationCounts,
  type EdgeDeactivationCounts,
} from './edgeDeactivationCounts'

export type IncidentEdgeDeactivation = {
  edgesDeactivated: EdgeDeactivationCounts
  clinicalSupportServicesWithoutBa: number
}

/**
 * Soft-delete every active edge that touches `orgId`.
 * One predicate update, not an id list read earlier. Counts only; no edge payload.
 */
export async function deactivateIncidentEdges(
  manager: EntityManager,
  orgId: number,
): Promise<IncidentEdgeDeactivation> {
  const deactivatedAt = new Date()
  const updated = await manager
    .createQueryBuilder()
    .update(OrgRelationship)
    .set({ deactivatedAt })
    .where('deactivated_at IS NULL')
    .andWhere('(source_org_id = :orgId OR target_org_id = :orgId)', { orgId })
    .execute()

  const stamped = await manager
    .getRepository(OrgRelationship)
    .createQueryBuilder('r')
    .where('r.deactivatedAt = :deactivatedAt', { deactivatedAt })
    .andWhere('(r.sourceOrgId = :orgId OR r.targetOrgId = :orgId)', { orgId })
    .getMany()

  const affected = updated.affected ?? 0
  if (stamped.length !== affected) {
    throw new Error(`org deactivation re-read ${stamped.length} edges after updating ${affected}`)
  }

  const edgesDeactivated = emptyEdgeDeactivationCounts()
  for (const row of stamped) {
    addEdgeDeactivationCount(edgesDeactivated, row.context)
  }

  const supportSourceIds = new Set(
    stamped
      .filter((row) => row.context === SUPPORT_SERVICE_CONTEXT_CODE)
      .map((row) => row.sourceOrgId),
  )
  let clinicalSupportServicesWithoutBa = 0
  for (const sourceId of supportSourceIds) {
    const source = await manager.getRepository(Org).findOne({ where: { id: sourceId } })
    if (
      source == null ||
      source.deactivatedAt != null ||
      source.type !== SUPPORT_SERVICE_ORG_TYPE_CODE
    ) {
      continue
    }
    if (!(await orgHasEnabledClinicalFeatures(manager, source.id, source.type))) {
      continue
    }
    const remaining = await loadActiveOutgoingSupportServiceEdges(manager, source.id)
    if (!remaining.some((edge) => edge.isHipaaBa)) {
      clinicalSupportServicesWithoutBa += 1
    }
  }

  return { edgesDeactivated, clinicalSupportServicesWithoutBa }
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
  prunedAssignmentPractices: number
  autoRevokedAssignments: number
  assignmentAudits: PrunedFeatureAssignmentAudit[]
  edgesDeactivated: EdgeDeactivationCounts
  clinicalSupportServicesWithoutBa: number
}> {
  org.deactivatedAt = new Date()
  await manager.getRepository(Org).save(org)
  const pruned = await pruneGroupMembershipsReachedThrough(manager, org.id, { includeSelf: false })
  const upstreamAssignments = await pruneFeatureAssignmentsReachedThrough(manager, org.id, {
    includeSelf: false,
    trigger: 'org_deactivated',
  })
  const ownAssignments = await revokeActiveFeatureAssignmentsForOrg(
    manager,
    org.id,
    'org_deactivated',
  )
  const edges = await deactivateIncidentEdges(manager, org.id)
  return {
    ...pruned,
    prunedAssignmentPractices: upstreamAssignments.prunedPractices,
    autoRevokedAssignments:
      upstreamAssignments.autoRevokedAssignments + ownAssignments.autoRevokedAssignments,
    assignmentAudits: [...upstreamAssignments.audits, ...ownAssignments.audits],
    ...edges,
  }
}
