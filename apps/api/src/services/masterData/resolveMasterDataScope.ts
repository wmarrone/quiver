import { IsNull, type DataSource } from 'typeorm'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'

const PORTFOLIO_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code

/**
 * Org ids whose contact/vendor master data is visible to `effectiveOrgId`.
 *
 * Always includes `effectiveOrgId`. When the org is a practice-group member
 * (active portfolio edge whose source Network has `is_practice_group`), also
 * includes that Network so the member can read/assign group-owned rows.
 *
 * Write paths must still restrict mutations to `org_id === effectiveOrgId`.
 */
export async function resolveMasterDataScopeOrgIds(
  dataSource: DataSource,
  effectiveOrgId: number,
): Promise<number[]> {
  const orgRepo = dataSource.getRepository(Org)
  const self = await orgRepo.findOne({ where: { id: effectiveOrgId } })
  if (self != null && self.deactivatedAt != null) {
    return [effectiveOrgId]
  }

  const relRepo = dataSource.getRepository(OrgRelationship)
  const edges = await relRepo.find({
    where: {
      targetOrgId: effectiveOrgId,
      context: PORTFOLIO_CONTEXT_CODE,
      deactivatedAt: IsNull(),
    },
  })
  if (edges.length === 0) {
    return [effectiveOrgId]
  }

  const parentIds = [...new Set(edges.map((e) => e.sourceOrgId))]
  const parents = await orgRepo.find({
    where: parentIds.map((id) => ({ id, deactivatedAt: IsNull() })),
  })
  const practiceGroupParentIds = parents.filter((o) => o.isPracticeGroup).map((o) => o.id)

  if (practiceGroupParentIds.length === 0) {
    return [effectiveOrgId]
  }

  return [effectiveOrgId, ...practiceGroupParentIds]
}
