import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Slice A freeze: published revision pointer, revision rows, and denormalized
 * frozen unit-months. Working schedules stay on vcp_plan_unit.model JSON.
 */
export class VcpPlanFreeze1745645100078 implements MigrationInterface {
  name = 'VcpPlanFreeze1745645100078'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan\`
        ADD COLUMN \`published_revision_number\` int unsigned NULL
    `)

    await queryRunner.query(`
      CREATE TABLE \`vcp_plan_revision\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`plan_id\` int NOT NULL,
        \`revision_number\` int unsigned NOT NULL,
        \`status\` varchar(32) NOT NULL,
        \`working_snapshot\` json NULL,
        \`published_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_vcp_plan_revision_plan_number\` (\`plan_id\`, \`revision_number\`),
        KEY \`IX_vcp_plan_revision_plan_status\` (\`plan_id\`, \`status\`),
        CONSTRAINT \`FK_vcp_plan_revision_plan\` FOREIGN KEY (\`plan_id\`) REFERENCES \`vcp_plan\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`vcp_plan_frozen_month\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`plan_id\` int NOT NULL,
        \`revision_number\` int unsigned NOT NULL,
        \`unit_id\` int NOT NULL,
        \`year\` smallint unsigned NOT NULL,
        \`month\` tinyint unsigned NOT NULL,
        \`unit_slug\` varchar(24) NOT NULL,
        \`label\` varchar(255) NOT NULL,
        \`scope_key\` varchar(64) NULL,
        \`location_id\` int NULL,
        \`payload\` json NOT NULL,
        \`projection_months\` smallint unsigned NOT NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_vcp_plan_frozen_month_addr\` (\`plan_id\`, \`revision_number\`, \`unit_id\`, \`year\`, \`month\`),
        KEY \`IX_vcp_plan_frozen_month_plan_rev\` (\`plan_id\`, \`revision_number\`),
        CONSTRAINT \`FK_vcp_plan_frozen_month_plan\` FOREIGN KEY (\`plan_id\`) REFERENCES \`vcp_plan\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_vcp_plan_frozen_month_unit\` FOREIGN KEY (\`unit_id\`) REFERENCES \`vcp_plan_unit\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`vcp_plan_frozen_month\``)
    await queryRunner.query(`DROP TABLE \`vcp_plan_revision\``)
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan\` DROP COLUMN \`published_revision_number\`
    `)
  }
}
