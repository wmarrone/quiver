import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Re-grain rpt_org_monthly_cohort_member to location + month.
 * Existing rows backfill to location_id = 0 (unattributed); recompute supersedes.
 */
export class RptOrgMonthlyCohortMemberLocation1745645100054 implements MigrationInterface {
  name = 'RptOrgMonthlyCohortMemberLocation1745645100054'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\`
        ADD COLUMN \`location_id\` int NOT NULL DEFAULT 0 AFTER \`org_id\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\`
        DROP INDEX \`UQ_rpt_org_monthly_cohort_member_org_month_cohort_patient\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\`
        ADD UNIQUE KEY \`UQ_rpt_org_monthly_cohort_member_org_loc_month_cohort_patient\`
          (\`org_id\`, \`location_id\`, \`year\`, \`month\`, \`cohort_type\`, \`patient_id\`)
    `)

    // Keep org+month+cohort read path for practice rollups (COUNT DISTINCT patient).
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\`
        DROP INDEX \`IX_rpt_org_monthly_cohort_member_org_month\`,
        ADD KEY \`IX_rpt_org_monthly_cohort_member_org_month\`
          (\`org_id\`, \`year\`, \`month\`, \`cohort_type\`),
        ADD KEY \`IX_rpt_org_monthly_cohort_member_org_loc_month\`
          (\`org_id\`, \`location_id\`, \`year\`, \`month\`, \`cohort_type\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\`
        DROP INDEX \`IX_rpt_org_monthly_cohort_member_org_loc_month\`,
        DROP INDEX \`IX_rpt_org_monthly_cohort_member_org_month\`,
        DROP INDEX \`UQ_rpt_org_monthly_cohort_member_org_loc_month_cohort_patient\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\`
        ADD UNIQUE KEY \`UQ_rpt_org_monthly_cohort_member_org_month_cohort_patient\`
          (\`org_id\`, \`year\`, \`month\`, \`cohort_type\`, \`patient_id\`),
        ADD KEY \`IX_rpt_org_monthly_cohort_member_org_month\`
          (\`org_id\`, \`year\`, \`month\`, \`cohort_type\`)
    `)

    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\`
        DROP COLUMN \`location_id\`
    `)
  }
}
