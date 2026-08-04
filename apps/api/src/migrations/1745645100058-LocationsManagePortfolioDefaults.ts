import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Grant `org-admin.locations.manage` to portfolio-shell org_admin roles so Networks
 * (and buying groups / franchisors) can manage practice locations under portfolio.
 * Snapshot source: `buildFeatureDefaultRows()` after adding org_admin to locations.manage.
 *
 * Practice_manager rows for locations.manage were seeded with the original locations
 * feature; this migration only adds the portfolio org_admin delta.
 */
const LOCATIONS_MANAGE_PORTFOLIO_DEFAULT_SEED = [
  { orgType: 1, roleKey: 'org_admin', featureKey: 'org-admin.locations.manage', enabled: true },
  { orgType: 4, roleKey: 'org_admin', featureKey: 'org-admin.locations.manage', enabled: true },
  { orgType: 6, roleKey: 'org_admin', featureKey: 'org-admin.locations.manage', enabled: true },
] as const

export class LocationsManagePortfolioDefaults1745645100058 implements MigrationInterface {
  name = 'LocationsManagePortfolioDefaults1745645100058'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const row of LOCATIONS_MANAGE_PORTFOLIO_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT IGNORE INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey, row.enabled ? 1 : 0],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const row of LOCATIONS_MANAGE_PORTFOLIO_DEFAULT_SEED) {
      await queryRunner.query(
        `DELETE FROM \`feature_default\`
         WHERE \`org_type\` = ? AND \`role_key\` = ? AND \`feature_key\` = ?`,
        [row.orgType, row.roleKey, row.featureKey],
      )
    }
  }
}
