import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Default feature access for `bullseye.viewer` (delta from catalog at migration time).
 * Snapshot source: `buildFeatureDefaultRows()` from `@quiver/types` after adding bullseye.viewer.
 */
const BULLSEYE_VIEWER_DEFAULT_SEED = [
  { orgType: 2, roleKey: 'practice_manager', featureKey: 'bullseye.viewer', enabled: true },
  { orgType: 2, roleKey: 'practice_provider', featureKey: 'bullseye.viewer', enabled: true },
  { orgType: 2, roleKey: 'practice_pcc', featureKey: 'bullseye.viewer', enabled: true },
  { orgType: 3, roleKey: 'practice_manager', featureKey: 'bullseye.viewer', enabled: true },
  { orgType: 3, roleKey: 'practice_provider', featureKey: 'bullseye.viewer', enabled: true },
  { orgType: 3, roleKey: 'practice_pcc', featureKey: 'bullseye.viewer', enabled: true },
] as const

export class BullseyeViewerFeature1745645100012 implements MigrationInterface {
  name = 'BullseyeViewerFeature1745645100012'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const row of BULLSEYE_VIEWER_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey, row.enabled ? 1 : 0],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`feature_default\` WHERE \`feature_key\` = 'bullseye.viewer'`,
    )
  }
}
