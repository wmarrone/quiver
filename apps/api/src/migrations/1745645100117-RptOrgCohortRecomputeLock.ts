import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * One cohort-recompute lock per org. Shared across API tasks.
 * A new holder takes the row only after `expires_at`.
 */
export class RptOrgCohortRecomputeLock1745645100117 implements MigrationInterface {
  name = 'RptOrgCohortRecomputeLock1745645100117'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`rpt_org_cohort_recompute_lock\` (
        \`org_id\` int NOT NULL,
        \`holder\` varchar(64) NOT NULL,
        \`acquired_at\` datetime(3) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`org_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `rpt_org_cohort_recompute_lock`')
  }
}
