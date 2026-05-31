import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Per-org EHR API connection state (bearer token ARN + preview + sync/test status).
 * The bearer token itself lives in AWS Secrets Manager.
 */
export class OrgEhrConnectionTable1745645100003 implements MigrationInterface {
  name = 'OrgEhrConnectionTable1745645100003'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`org_ehr_connection\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`bearer_token_secret_arn\` varchar(2048) NOT NULL,
        \`bearer_token_preview\` varchar(16) NOT NULL,
        \`bearer_token_rotated_at\` datetime(3) NULL,
        \`last_test_at\` datetime(3) NULL,
        \`last_test_status\` varchar(16) NULL,
        \`last_test_error\` text NULL,
        \`last_sync_at\` datetime(3) NULL,
        \`last_sync_run_id\` bigint NULL,
        \`last_sync_status\` varchar(16) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_org_ehr_connection_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_org_ehr_connection_org\` (\`org_id\`),
        CONSTRAINT \`FK_org_ehr_connection_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_org_ehr_connection_last_sync_run\` FOREIGN KEY (\`last_sync_run_id\`) REFERENCES \`cdr_ingestion_run\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`org_ehr_connection\``)
  }
}
