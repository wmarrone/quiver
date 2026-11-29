import type { DataSource } from 'typeorm'
import { Org } from '../../../apps/api/src/entities/Org'
import { replaceOrgFeatureGrants } from '../../../apps/api/src/services/featureAccess/materializeOrgFeatureGrants'

export async function seedOrg(
  ds: DataSource,
  p: { name: string; type: number; isHipaaCe?: boolean; isPracticeGroup?: boolean },
): Promise<Org> {
  const o = new Org()
  o.name = p.name
  o.type = p.type
  o.isHipaaCe = p.isHipaaCe ?? false
  o.isPracticeGroup = p.isPracticeGroup ?? false
  o.deactivatedAt = null
  const saved = await ds.getRepository(Org).save(o)
  // Direct inserts skip the org-create path, which copies feature_default onto the org.
  await replaceOrgFeatureGrants(ds.manager, saved.id, saved.type, saved.isPracticeGroup, null)
  return saved
}
