import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Nullable definition version on cohort rows and planner snapshots.
 * Existing rows stay null ("not stamped") and are not rewritten.
 */
export class CohortDefinitionVersion1745645100118 implements MigrationInterface {
  name = 'CohortDefinitionVersion1745645100118'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\`
        ADD COLUMN \`definition_version\` int NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_materialized\`
        ADD COLUMN \`definition_version\` int NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_planner_metric_snapshot\`
        ADD COLUMN \`definition_version\` int NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_planner_metric_snapshot\` DROP COLUMN \`definition_version\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_materialized\` DROP COLUMN \`definition_version\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\` DROP COLUMN \`definition_version\`
    `)
  }
}
