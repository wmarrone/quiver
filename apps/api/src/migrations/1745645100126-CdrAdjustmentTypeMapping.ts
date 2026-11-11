import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Per-org adjustment type roles and the revision stamped on planner and history rows. */
export class CdrAdjustmentTypeMapping1745645100126 implements MigrationInterface {
  name = 'CdrAdjustmentTypeMapping1745645100126'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_adjustment_type_mapping\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`adjustment_type\` varchar(64) NOT NULL,
        \`role\` varchar(32) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_adjustment_type_mapping_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_adjustment_type_mapping_org_type\` (\`org_id\`, \`adjustment_type\`),
        CONSTRAINT \`FK_cdr_adjustment_type_mapping_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`cdr_concession_mapping_revision\` (
        \`org_id\` int NOT NULL,
        \`current_revision\` int NOT NULL DEFAULT 0,
        \`recomputed_revision\` int NOT NULL DEFAULT 0,
        \`recomputing_revision\` int NULL,
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`org_id\`),
        CONSTRAINT \`FK_cdr_concession_mapping_revision_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_planner_metric_snapshot\`
        ADD COLUMN \`concession_mapping_revision\` int NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_location_monthly_kpi_snapshot\`
        ADD COLUMN \`concession_mapping_revision\` int NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_location_monthly_kpi_snapshot\`
        DROP COLUMN \`concession_mapping_revision\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_planner_metric_snapshot\`
        DROP COLUMN \`concession_mapping_revision\`
    `)
    await queryRunner.query(`DROP TABLE \`cdr_concession_mapping_revision\``)
    await queryRunner.query(`DROP TABLE \`cdr_adjustment_type_mapping\``)
  }
}
