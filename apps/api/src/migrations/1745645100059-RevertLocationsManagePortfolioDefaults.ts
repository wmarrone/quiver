import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Undo portfolio org_admin grants for `org-admin.locations.manage` seeded by
 * LocationsManagePortfolioDefaults1745645100058. Portfolio IWMS locations now
 * use `operational.facilities.manage` under Operational, not org-admin.
 */
const LOCATIONS_MANAGE_PORTFOLIO_DEFAULT_SEED = [
  { orgType: 1, roleKey: 'org_admin', featureKey: 'org-admin.locations.manage' },
  { orgType: 4, roleKey: 'org_admin', featureKey: 'org-admin.locations.manage' },
  { orgType: 6, roleKey: 'org_admin', featureKey: 'org-admin.locations.manage' },
] as const

export class RevertLocationsManagePortfolioDefaults1745645100059 implements MigrationInterface {
  name = 'RevertLocationsManagePortfolioDefaults1745645100059'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const row of LOCATIONS_MANAGE_PORTFOLIO_DEFAULT_SEED) {
      await queryRunner.query(
        `DELETE FROM \`feature_default\`
         WHERE \`org_type\` = ? AND \`role_key\` = ? AND \`feature_key\` = ?`,
        [row.orgType, row.roleKey, row.featureKey],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const row of LOCATIONS_MANAGE_PORTFOLIO_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT IGNORE INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, 1, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey],
      )
    }
  }
}
