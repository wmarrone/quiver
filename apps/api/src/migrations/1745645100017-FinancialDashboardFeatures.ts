import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Default feature access for financial dashboard features (delta from catalog at migration time).
 * Snapshot source: `buildFeatureDefaultRows()` from `@quiver/types` after adding financial dashboards.
 */
const FINANCIAL_DASHBOARD_DEFAULT_SEED = [
  { orgType: 7, roleKey: 'org_admin', featureKey: 'financial.dashboard.portfolio', enabled: true },
  { orgType: 7, roleKey: 'org_user', featureKey: 'financial.dashboard.portfolio', enabled: true },
  { orgType: 6, roleKey: 'org_admin', featureKey: 'financial.dashboard.portfolio', enabled: true },
  { orgType: 6, roleKey: 'org_user', featureKey: 'financial.dashboard.portfolio', enabled: true },
  { orgType: 1, roleKey: 'org_admin', featureKey: 'financial.dashboard.portfolio', enabled: true },
  { orgType: 1, roleKey: 'org_user', featureKey: 'financial.dashboard.portfolio', enabled: true },
  { orgType: 4, roleKey: 'org_admin', featureKey: 'financial.dashboard.portfolio', enabled: true },
  { orgType: 4, roleKey: 'org_user', featureKey: 'financial.dashboard.portfolio', enabled: true },
  { orgType: 5, roleKey: 'org_admin', featureKey: 'financial.dashboard.portfolio', enabled: true },
  { orgType: 5, roleKey: 'org_user', featureKey: 'financial.dashboard.portfolio', enabled: true },
  {
    orgType: 2,
    roleKey: 'practice_manager',
    featureKey: 'financial.dashboard.practice',
    enabled: true,
  },
  {
    orgType: 2,
    roleKey: 'practice_provider',
    featureKey: 'financial.dashboard.practice',
    enabled: true,
  },
  {
    orgType: 2,
    roleKey: 'practice_pcc',
    featureKey: 'financial.dashboard.practice',
    enabled: true,
  },
  {
    orgType: 3,
    roleKey: 'practice_manager',
    featureKey: 'financial.dashboard.practice',
    enabled: true,
  },
  {
    orgType: 3,
    roleKey: 'practice_provider',
    featureKey: 'financial.dashboard.practice',
    enabled: true,
  },
  {
    orgType: 3,
    roleKey: 'practice_pcc',
    featureKey: 'financial.dashboard.practice',
    enabled: true,
  },
] as const

export class FinancialDashboardFeatures1745645100017 implements MigrationInterface {
  name = 'FinancialDashboardFeatures1745645100017'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const row of FINANCIAL_DASHBOARD_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT IGNORE INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey, row.enabled ? 1 : 0],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`feature_default\` WHERE \`feature_key\` IN ('financial.dashboard.practice', 'financial.dashboard.portfolio')`,
    )
  }
}
