import type { DataSource } from 'typeorm'
import { replaceOrgFeatureGrants } from '../../../apps/api/src/services/featureAccess/materializeOrgFeatureGrants'

/** Materialize Platform-org grants so requireFeature matches ADR-0004 (no operator bypass). */
export async function seedPlatformAdminGrants(
  ds: DataSource,
  orgId: number,
  orgType: number,
): Promise<void> {
  await ds.transaction(async (em) => {
    await replaceOrgFeatureGrants(em, orgId, orgType, null, { platformAdminAllFeatures: true })
  })
}
