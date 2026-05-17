import { IsNull, type DataSource } from 'typeorm'
import { holdingCycleWouldExistWithEdges } from '@quiver/types'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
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
  return holdingCycleWouldExistWithEdges(rows, sourceOrgId, targetOrgId)
}
