import type { DataSource } from 'typeorm'
import { OrgRelationship } from '../../../apps/api/src/entities/OrgRelationship'

export async function seedRelationship(
  ds: DataSource,
  p: {
    sourceOrgId: number
    targetOrgId: number
    context: number
    isHipaaBa?: boolean
  },
): Promise<OrgRelationship> {
  const r = new OrgRelationship()
  r.sourceOrgId = p.sourceOrgId
  r.targetOrgId = p.targetOrgId
  r.context = p.context
  r.isHipaaBa = p.isHipaaBa ?? false
  r.deactivatedAt = null
  r.metadata = null
  return ds.getRepository(OrgRelationship).save(r)
}
