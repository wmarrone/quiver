import type { MigrationInterface, QueryRunner } from 'typeorm'

export class RptProviderHours1745645100026 implements MigrationInterface {
  name = 'RptProviderHours1745645100026'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`rpt_provider_location_assignment\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`location_id\` int NOT NULL,
        \`cdr_ehr_user_id\` int NOT NULL,
        \`weekly_hours\` decimal(6,2) NOT NULL,
        \`effective_start\` date NOT NULL,
        \`effective_end\` date NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_rpt_provider_location_assignment_slug\` (\`slug\`),
        KEY \`IX_rpt_provider_location_assignment_org_location\` (\`org_id\`, \`location_id\`, \`deactivated_at\`),
        KEY \`IX_rpt_provider_location_assignment_org_provider\` (\`org_id\`, \`cdr_ehr_user_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_rpt_provider_location_assignment_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_rpt_provider_location_assignment_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_rpt_provider_location_assignment_cdr_ehr_user\` FOREIGN KEY (\`cdr_ehr_user_id\`) REFERENCES \`cdr_ehr_user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`rpt_location_monthly_hours\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`location_id\` int NOT NULL,
        \`year\` smallint NOT NULL,
        \`month\` tinyint NOT NULL,
        \`hours\` decimal(10,2) NOT NULL,
        \`source\` varchar(16) NOT NULL,
        \`updated_by_user_id\` int NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_rpt_location_monthly_hours_org_location_month\` (\`org_id\`, \`location_id\`, \`year\`, \`month\`),
        KEY \`IX_rpt_location_monthly_hours_org_year_month\` (\`org_id\`, \`year\`, \`month\`),
        CONSTRAINT \`FK_rpt_location_monthly_hours_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_rpt_location_monthly_hours_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_rpt_location_monthly_hours_updated_by\` FOREIGN KEY (\`updated_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`rpt_location_monthly_hours\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`rpt_provider_location_assignment\``)
  }
}
