import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Default feature access for operational features (delta from catalog at migration time).
 * Snapshot source: `buildFeatureDefaultRows()` from `@quiver/types` after adding operational features.
 */
const OPERATIONAL_FEATURES_DEFAULT_SEED = [
  { orgType: 7, roleKey: 'org_admin', featureKey: 'operational.facilities.manage', enabled: true },
  { orgType: 7, roleKey: 'org_admin', featureKey: 'operational.equipment.manage', enabled: true },
  { orgType: 7, roleKey: 'org_user', featureKey: 'operational.facilities.manage', enabled: true },
  { orgType: 7, roleKey: 'org_user', featureKey: 'operational.equipment.manage', enabled: true },
  { orgType: 6, roleKey: 'org_admin', featureKey: 'operational.facilities.manage', enabled: true },
  { orgType: 6, roleKey: 'org_admin', featureKey: 'operational.equipment.manage', enabled: true },
  { orgType: 6, roleKey: 'org_user', featureKey: 'operational.facilities.manage', enabled: true },
  { orgType: 6, roleKey: 'org_user', featureKey: 'operational.equipment.manage', enabled: true },
  { orgType: 1, roleKey: 'org_admin', featureKey: 'operational.facilities.manage', enabled: true },
  { orgType: 1, roleKey: 'org_admin', featureKey: 'operational.equipment.manage', enabled: true },
  { orgType: 1, roleKey: 'org_user', featureKey: 'operational.facilities.manage', enabled: true },
  { orgType: 1, roleKey: 'org_user', featureKey: 'operational.equipment.manage', enabled: true },
  { orgType: 4, roleKey: 'org_admin', featureKey: 'operational.facilities.manage', enabled: true },
  { orgType: 4, roleKey: 'org_admin', featureKey: 'operational.equipment.manage', enabled: true },
  { orgType: 4, roleKey: 'org_user', featureKey: 'operational.facilities.manage', enabled: true },
  { orgType: 4, roleKey: 'org_user', featureKey: 'operational.equipment.manage', enabled: true },
  { orgType: 5, roleKey: 'org_admin', featureKey: 'operational.facilities.manage', enabled: true },
  { orgType: 5, roleKey: 'org_admin', featureKey: 'operational.equipment.manage', enabled: true },
  { orgType: 5, roleKey: 'org_user', featureKey: 'operational.facilities.manage', enabled: true },
  { orgType: 5, roleKey: 'org_user', featureKey: 'operational.equipment.manage', enabled: true },
  {
    orgType: 2,
    roleKey: 'practice_manager',
    featureKey: 'operational.facilities.manage',
    enabled: true,
  },
  {
    orgType: 2,
    roleKey: 'practice_manager',
    featureKey: 'operational.equipment.manage',
    enabled: true,
  },
  {
    orgType: 3,
    roleKey: 'practice_manager',
    featureKey: 'operational.facilities.manage',
    enabled: true,
  },
  {
    orgType: 3,
    roleKey: 'practice_manager',
    featureKey: 'operational.equipment.manage',
    enabled: true,
  },
] as const

export class OperationalFeatures1745645100018 implements MigrationInterface {
  name = 'OperationalFeatures1745645100018'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const row of OPERATIONAL_FEATURES_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT IGNORE INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey, row.enabled ? 1 : 0],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`feature_default\` WHERE \`feature_key\` IN ('operational.facilities.manage', 'operational.equipment.manage')`,
    )
  }
}
