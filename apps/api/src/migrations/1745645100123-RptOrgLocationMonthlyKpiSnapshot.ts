import type { MigrationInterface, QueryRunner } from 'typeorm'

export class RptOrgLocationMonthlyKpiSnapshot1745645100123 implements MigrationInterface {
  name = 'RptOrgLocationMonthlyKpiSnapshot1745645100123'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`rpt_org_location_monthly_kpi_snapshot\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`location_id\` int NOT NULL,
        \`year\` smallint NOT NULL,
        \`month\` tinyint NOT NULL,
        \`primitives\` json NOT NULL,
        \`computation_version\` int NOT NULL,
        \`definition_version\` int NOT NULL,
        \`computed_at\` datetime(3) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_rpt_kpi_snapshot_org_location_month\` (\`org_id\`, \`location_id\`, \`year\`, \`month\`),
        CONSTRAINT \`FK_rpt_kpi_snapshot_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `rpt_org_location_monthly_kpi_snapshot`')
  }
}
