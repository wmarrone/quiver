import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Dry-run receipt for a manual planner rebuild, and the origin of a
 * vcp.precompute row. The origin is a column. It is not part of the payload.
 */
export class CohortRecomputeReceipt1745645100119 implements MigrationInterface {
  name = 'CohortRecomputeReceipt1745645100119'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cohort_recompute_receipt\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`channel\` varchar(16) NOT NULL,
        \`org_id\` int NOT NULL,
        \`trailing_months\` int NOT NULL,
        \`definition_version\` int NOT NULL,
        \`requested_by_user_id\` int NULL,
        \`acting_as_user_id\` int NULL,
        \`created_at\` datetime(3) NOT NULL,
        \`used_at\` datetime(3) NULL,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cohort_recompute_receipt_slug\` (\`slug\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      ALTER TABLE \`scheduled_work_item\`
        ADD COLUMN \`origin\` varchar(32) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`scheduled_work_item\` DROP COLUMN \`origin\`
    `)
    await queryRunner.query('DROP TABLE IF EXISTS `cohort_recompute_receipt`')
  }
}
