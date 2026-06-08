import type { MigrationInterface, QueryRunner } from 'typeorm'

export class RptOrgMonthlyPatientCohorts1745645100029 implements MigrationInterface {
  name = 'RptOrgMonthlyPatientCohorts1745645100029'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`rpt_org_monthly_cohort_materialized\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`year\` smallint NOT NULL,
        \`month\` tinyint NOT NULL,
        \`computed_at\` datetime(3) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_rpt_org_monthly_cohort_materialized_org_month\` (\`org_id\`, \`year\`, \`month\`),
        CONSTRAINT \`FK_rpt_org_monthly_cohort_materialized_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`rpt_org_monthly_cohort_member\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`year\` smallint NOT NULL,
        \`month\` tinyint NOT NULL,
        \`cohort_type\` enum('new_patient','repurchase') NOT NULL,
        \`patient_id\` int NOT NULL,
        \`test_at\` datetime(3) NULL,
        \`computed_at\` datetime(3) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_rpt_org_monthly_cohort_member_org_month_cohort_patient\` (\`org_id\`, \`year\`, \`month\`, \`cohort_type\`, \`patient_id\`),
        KEY \`IX_rpt_org_monthly_cohort_member_org_month\` (\`org_id\`, \`year\`, \`month\`, \`cohort_type\`),
        CONSTRAINT \`FK_rpt_org_monthly_cohort_member_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`rpt_org_monthly_cohort_member\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`rpt_org_monthly_cohort_materialized\``)
  }
}
