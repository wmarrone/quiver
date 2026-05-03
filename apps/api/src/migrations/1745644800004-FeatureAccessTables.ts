import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * App/feature defaults and per-org overrides (see `packages/types/src/featureCatalog.ts`).
 *
 * Seed rows are frozen at migration authoring time (do not import live catalog code here).
 * Snapshot source: `buildAppDefaultRows()` / `buildFeatureDefaultRows()` from `@quiver/types`
 * as of migration 1745644800004.
 *
 * To regenerate a snapshot when authoring a **new** follow-up migration (never re-edit this file):
 * 1. `pnpm --filter @quiver/types build`
 * 2. From `packages/types`: `pnpm exec node --input-type=module -e "import { buildAppDefaultRows, buildFeatureDefaultRows } from './dist/index.js'; console.log(JSON.stringify({ appDefaults: [...buildAppDefaultRows()], featureDefaults: [...buildFeatureDefaultRows()] }, null, 2))"`
 * Copy the printed JSON into the new migration as delta inserts only.
 */
const APP_DEFAULT_SEED = [
  { orgType: 0, roleKey: 'platform_admin', appKey: 'acquisitions', enabled: true },
  { orgType: 0, roleKey: 'platform_admin', appKey: 'org-admin', enabled: true },
  { orgType: 0, roleKey: 'platform_admin', appKey: 'platform-admin', enabled: true },
  { orgType: 0, roleKey: 'platform_user', appKey: 'acquisitions', enabled: true },
  { orgType: 1, roleKey: 'org_admin', appKey: 'acquisitions', enabled: true },
  { orgType: 1, roleKey: 'org_admin', appKey: 'org-admin', enabled: true },
  { orgType: 1, roleKey: 'org_user', appKey: 'acquisitions', enabled: true },
  { orgType: 2, roleKey: 'practice_manager', appKey: 'acquisitions', enabled: true },
  { orgType: 2, roleKey: 'practice_manager', appKey: 'org-admin', enabled: true },
  { orgType: 2, roleKey: 'practice_provider', appKey: 'acquisitions', enabled: true },
  { orgType: 2, roleKey: 'practice_pcc', appKey: 'acquisitions', enabled: true },
  { orgType: 3, roleKey: 'practice_manager', appKey: 'acquisitions', enabled: true },
  { orgType: 3, roleKey: 'practice_manager', appKey: 'org-admin', enabled: true },
  { orgType: 3, roleKey: 'practice_provider', appKey: 'acquisitions', enabled: true },
  { orgType: 3, roleKey: 'practice_pcc', appKey: 'acquisitions', enabled: true },
  { orgType: 4, roleKey: 'org_admin', appKey: 'acquisitions', enabled: true },
  { orgType: 4, roleKey: 'org_admin', appKey: 'org-admin', enabled: true },
  { orgType: 4, roleKey: 'org_user', appKey: 'acquisitions', enabled: true },
  { orgType: 5, roleKey: 'org_admin', appKey: 'acquisitions', enabled: true },
  { orgType: 5, roleKey: 'org_admin', appKey: 'org-admin', enabled: true },
  { orgType: 5, roleKey: 'org_user', appKey: 'acquisitions', enabled: true },
  { orgType: 6, roleKey: 'org_admin', appKey: 'acquisitions', enabled: true },
  { orgType: 6, roleKey: 'org_admin', appKey: 'org-admin', enabled: true },
  { orgType: 6, roleKey: 'org_user', appKey: 'acquisitions', enabled: true },
  { orgType: 7, roleKey: 'org_admin', appKey: 'acquisitions', enabled: true },
  { orgType: 7, roleKey: 'org_admin', appKey: 'org-admin', enabled: true },
  { orgType: 7, roleKey: 'org_user', appKey: 'acquisitions', enabled: true },
] as const

const FEATURE_DEFAULT_SEED = [
  { orgType: 0, roleKey: 'platform_admin', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 0, roleKey: 'platform_admin', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 0, roleKey: 'platform_admin', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 0, roleKey: 'platform_admin', featureKey: 'org-admin.users.manage', enabled: true },
  {
    orgType: 0,
    roleKey: 'platform_admin',
    featureKey: 'org-admin.locations.manage',
    enabled: true,
  },
  {
    orgType: 0,
    roleKey: 'platform_admin',
    featureKey: 'platform-admin.orgs.manage',
    enabled: true,
  },
  {
    orgType: 0,
    roleKey: 'platform_admin',
    featureKey: 'platform-admin.auth-domains.manage',
    enabled: true,
  },
  {
    orgType: 0,
    roleKey: 'platform_admin',
    featureKey: 'platform-admin.relationships.manage',
    enabled: true,
  },
  {
    orgType: 0,
    roleKey: 'platform_admin',
    featureKey: 'platform-admin.feature-access.manage',
    enabled: true,
  },
  { orgType: 0, roleKey: 'platform_user', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 0, roleKey: 'platform_user', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 0, roleKey: 'platform_user', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 1, roleKey: 'org_admin', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 1, roleKey: 'org_admin', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 1, roleKey: 'org_admin', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 1, roleKey: 'org_admin', featureKey: 'org-admin.users.manage', enabled: true },
  { orgType: 1, roleKey: 'org_user', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 1, roleKey: 'org_user', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 1, roleKey: 'org_user', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 2, roleKey: 'practice_manager', featureKey: 'acquisitions.summary', enabled: true },
  {
    orgType: 2,
    roleKey: 'practice_manager',
    featureKey: 'acquisitions.pnl-summary',
    enabled: true,
  },
  { orgType: 2, roleKey: 'practice_manager', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 2, roleKey: 'practice_manager', featureKey: 'org-admin.users.manage', enabled: true },
  {
    orgType: 2,
    roleKey: 'practice_manager',
    featureKey: 'org-admin.locations.manage',
    enabled: true,
  },
  { orgType: 2, roleKey: 'practice_provider', featureKey: 'acquisitions.summary', enabled: true },
  {
    orgType: 2,
    roleKey: 'practice_provider',
    featureKey: 'acquisitions.pnl-summary',
    enabled: true,
  },
  {
    orgType: 2,
    roleKey: 'practice_provider',
    featureKey: 'acquisitions.parameters',
    enabled: true,
  },
  { orgType: 2, roleKey: 'practice_pcc', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 2, roleKey: 'practice_pcc', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 2, roleKey: 'practice_pcc', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 3, roleKey: 'practice_manager', featureKey: 'acquisitions.summary', enabled: true },
  {
    orgType: 3,
    roleKey: 'practice_manager',
    featureKey: 'acquisitions.pnl-summary',
    enabled: true,
  },
  { orgType: 3, roleKey: 'practice_manager', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 3, roleKey: 'practice_manager', featureKey: 'org-admin.users.manage', enabled: true },
  {
    orgType: 3,
    roleKey: 'practice_manager',
    featureKey: 'org-admin.locations.manage',
    enabled: true,
  },
  { orgType: 3, roleKey: 'practice_provider', featureKey: 'acquisitions.summary', enabled: true },
  {
    orgType: 3,
    roleKey: 'practice_provider',
    featureKey: 'acquisitions.pnl-summary',
    enabled: true,
  },
  {
    orgType: 3,
    roleKey: 'practice_provider',
    featureKey: 'acquisitions.parameters',
    enabled: true,
  },
  { orgType: 3, roleKey: 'practice_pcc', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 3, roleKey: 'practice_pcc', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 3, roleKey: 'practice_pcc', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 4, roleKey: 'org_admin', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 4, roleKey: 'org_admin', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 4, roleKey: 'org_admin', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 4, roleKey: 'org_admin', featureKey: 'org-admin.users.manage', enabled: true },
  { orgType: 4, roleKey: 'org_user', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 4, roleKey: 'org_user', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 4, roleKey: 'org_user', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 5, roleKey: 'org_admin', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 5, roleKey: 'org_admin', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 5, roleKey: 'org_admin', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 5, roleKey: 'org_admin', featureKey: 'org-admin.users.manage', enabled: true },
  { orgType: 5, roleKey: 'org_user', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 5, roleKey: 'org_user', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 5, roleKey: 'org_user', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 6, roleKey: 'org_admin', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 6, roleKey: 'org_admin', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 6, roleKey: 'org_admin', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 6, roleKey: 'org_admin', featureKey: 'org-admin.users.manage', enabled: true },
  { orgType: 6, roleKey: 'org_user', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 6, roleKey: 'org_user', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 6, roleKey: 'org_user', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 7, roleKey: 'org_admin', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 7, roleKey: 'org_admin', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 7, roleKey: 'org_admin', featureKey: 'acquisitions.parameters', enabled: true },
  { orgType: 7, roleKey: 'org_admin', featureKey: 'org-admin.users.manage', enabled: true },
  { orgType: 7, roleKey: 'org_user', featureKey: 'acquisitions.summary', enabled: true },
  { orgType: 7, roleKey: 'org_user', featureKey: 'acquisitions.pnl-summary', enabled: true },
  { orgType: 7, roleKey: 'org_user', featureKey: 'acquisitions.parameters', enabled: true },
] as const

export class FeatureAccessTables1745644800004 implements MigrationInterface {
  name = 'FeatureAccessTables1745644800004'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`app_default\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_type\` tinyint unsigned NOT NULL,
        \`role_key\` varchar(40) NOT NULL,
        \`app_key\` varchar(64) NOT NULL,
        \`enabled\` tinyint(1) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_app_default_org_type_role_app\` (\`org_type\`, \`role_key\`, \`app_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`feature_default\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_type\` tinyint unsigned NOT NULL,
        \`role_key\` varchar(40) NOT NULL,
        \`feature_key\` varchar(64) NOT NULL,
        \`enabled\` tinyint(1) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_feature_default_org_type_role_feature\` (\`org_type\`, \`role_key\`, \`feature_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`org_app_override\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`role_key\` varchar(40) NOT NULL,
        \`app_key\` varchar(64) NOT NULL,
        \`enabled\` tinyint(1) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_org_app_override_org_role_app\` (\`org_id\`, \`role_key\`, \`app_key\`),
        CONSTRAINT \`FK_org_app_override_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`org_feature_override\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`role_key\` varchar(40) NOT NULL,
        \`feature_key\` varchar(64) NOT NULL,
        \`enabled\` tinyint(1) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_org_feature_override_org_role_feature\` (\`org_id\`, \`role_key\`, \`feature_key\`),
        CONSTRAINT \`FK_org_feature_override_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    for (const row of APP_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT INTO \`app_default\` (\`org_type\`, \`role_key\`, \`app_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.appKey, row.enabled ? 1 : 0],
      )
    }

    for (const row of FEATURE_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey, row.enabled ? 1 : 0],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`org_feature_override\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`org_app_override\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`feature_default\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`app_default\``)
  }
}
