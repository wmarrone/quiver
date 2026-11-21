import { IsNull, type DataSource } from 'typeorm'
import { holdingCycleWouldExistWithEdges } from '@quiver/types'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'

const HOLDING_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code

/**
 * BFS check: returns true if adding a `holding` edge from `sourceOrgId` → `targetOrgId`
 * would create a cycle.
 */
export async function holdingCycleWouldExist(
  dataSource: DataSource,
  sourceOrgId: number,
  targetOrgId: number,
): Promise<boolean> {
  const relRepo = dataSource.getRepository(OrgRelationship)
  const rows = await relRepo.find({
    where: { context: HOLDING_CONTEXT_CODE, deactivatedAt: IsNull() },
    select: ['sourceOrgId', 'targetOrgId'],
  })
  const endpointIds = [...new Set(rows.flatMap((r) => [r.sourceOrgId, r.targetOrgId]))]
  if (endpointIds.length === 0) {
    return holdingCycleWouldExistWithEdges(rows, sourceOrgId, targetOrgId)
  }
  const activeOrgs = await dataSource.getRepository(Org).find({
    where: endpointIds.map((id) => ({ id, deactivatedAt: IsNull() })),
    select: ['id'],
  })
  const activeIds = new Set(activeOrgs.map((o) => o.id))
  const live = rows.filter((r) => activeIds.has(r.sourceOrgId) && activeIds.has(r.targetOrgId))
  return holdingCycleWouldExistWithEdges(live, sourceOrgId, targetOrgId)
}
