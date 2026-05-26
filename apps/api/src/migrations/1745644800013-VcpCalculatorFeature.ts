import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Default feature access for `vcp.calculator` (delta from catalog at migration time).
 * Snapshot source: `buildFeatureDefaultRows()` from `@quiver/types` after adding vcp.calculator.
 */
const VCP_CALCULATOR_DEFAULT_SEED = [
  { orgType: 1, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 1, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 2, roleKey: 'practice_manager', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 2, roleKey: 'practice_provider', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 2, roleKey: 'practice_pcc', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 3, roleKey: 'practice_manager', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 3, roleKey: 'practice_provider', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 3, roleKey: 'practice_pcc', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 4, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 4, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 5, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 5, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 6, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 6, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 7, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
  { orgType: 7, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
] as const

export class VcpCalculatorFeature1745644800013 implements MigrationInterface {
  name = 'VcpCalculatorFeature1745644800013'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const row of VCP_CALCULATOR_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey, row.enabled ? 1 : 0],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`feature_default\` WHERE \`feature_key\` = 'vcp.calculator'`,
    )
  }
}
