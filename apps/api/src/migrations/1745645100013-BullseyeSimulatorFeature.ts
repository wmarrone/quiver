import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Default feature access for `bullseye.simulator` (platform org users only).
 */
const BULLSEYE_SIMULATOR_DEFAULT_SEED = [
  { orgType: 0, roleKey: 'platform_admin', featureKey: 'bullseye.simulator', enabled: true },
  { orgType: 0, roleKey: 'platform_user', featureKey: 'bullseye.simulator', enabled: true },
] as const

export class BullseyeSimulatorFeature1745645100013 implements MigrationInterface {
  name = 'BullseyeSimulatorFeature1745645100013'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const row of BULLSEYE_SIMULATOR_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT IGNORE INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey, row.enabled ? 1 : 0],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`feature_default\` WHERE \`feature_key\` = 'bullseye.simulator'`,
    )
  }
}
