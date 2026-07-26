import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Value Creation Plan persistence: owner-scoped plans, virtual groups, and
 * edge-level units (bound org/location or unbound virtual sites).
 */
export class VcpPlan1745645100057 implements MigrationInterface {
  name = 'VcpPlan1745645100057'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`vcp_plan\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`name\` varchar(255) NOT NULL,
        \`status\` varchar(32) NOT NULL,
        \`kind\` varchar(32) NOT NULL,
        \`start_date\` date NULL,
        \`end_date\` date NULL,
        \`projection_months\` smallint unsigned NOT NULL DEFAULT 36,
        \`default_model\` json NULL,
        \`notes\` text NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_vcp_plan_slug\` (\`slug\`),
        KEY \`IX_vcp_plan_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_vcp_plan_org_status\` (\`org_id\`, \`status\`),
        CONSTRAINT \`FK_vcp_plan_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`vcp_plan_group\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`plan_id\` int NOT NULL,
        \`parent_group_id\` int NULL,
        \`name\` varchar(255) NOT NULL,
        \`sort_order\` int NOT NULL DEFAULT 0,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_vcp_plan_group_slug\` (\`slug\`),
        KEY \`IX_vcp_plan_group_plan_deactivated\` (\`plan_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_vcp_plan_group_plan\` FOREIGN KEY (\`plan_id\`) REFERENCES \`vcp_plan\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_vcp_plan_group_parent\` FOREIGN KEY (\`parent_group_id\`) REFERENCES \`vcp_plan_group\` (\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`vcp_plan_unit\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`plan_id\` int NOT NULL,
        \`group_id\` int NULL,
        \`label\` varchar(255) NOT NULL,
        \`target_org_id\` int NULL,
        \`location_id\` int NULL,
        \`scope_key\` varchar(64) NULL,
        \`model\` json NOT NULL,
        \`sort_order\` int NOT NULL DEFAULT 0,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_vcp_plan_unit_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_vcp_plan_unit_plan_scope\` (\`plan_id\`, \`scope_key\`),
        KEY \`IX_vcp_plan_unit_plan_deactivated\` (\`plan_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_vcp_plan_unit_plan\` FOREIGN KEY (\`plan_id\`) REFERENCES \`vcp_plan\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_vcp_plan_unit_group\` FOREIGN KEY (\`group_id\`) REFERENCES \`vcp_plan_group\` (\`id\`) ON DELETE SET NULL,
        CONSTRAINT \`FK_vcp_plan_unit_target_org\` FOREIGN KEY (\`target_org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_vcp_plan_unit_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`vcp_plan_unit\``)
    await queryRunner.query(`DROP TABLE \`vcp_plan_group\``)
    await queryRunner.query(`DROP TABLE \`vcp_plan\``)
  }
}
