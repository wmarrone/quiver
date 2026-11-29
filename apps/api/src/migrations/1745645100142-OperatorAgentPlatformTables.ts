import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * QVR-171: Operator agent platform tables and supporting columns/indexes.
 *
 * - `platform_job_run`: scheduled background job heartbeats (R4).
 * - `assistant_oauth_grant.connector_kind`: closed connector kind recorded at Approve (R8).
 * - `assistant_deactivate_token`: extended for R10 confirmed changes (wider `resource`,
 *   nullable `record_updated_at`, nullable `state_fingerprint` and `payload_hash`).
 * - `audit_log`: `IX_audit_action_created` index for R7 security-event reads and R5 spike /
 *   access-path queries.
 */
export class OperatorAgentPlatformTables1745645100142 implements MigrationInterface {
  name = 'OperatorAgentPlatformTables1745645100142'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`platform_job_run\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`job_key\` varchar(64) NOT NULL,
        \`started_at\` datetime(3) NOT NULL,
        \`finished_at\` datetime(3) NULL,
        \`outcome\` varchar(16) NULL,
        \`counts\` json NULL,
        \`error_code\` varchar(64) NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_platform_job_run_slug\` (\`slug\`),
        KEY \`IX_platform_job_run_key_started\` (\`job_key\`, \`started_at\`),
        KEY \`IX_platform_job_run_started\` (\`started_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      ALTER TABLE \`assistant_oauth_grant\`
        ADD COLUMN \`connector_kind\` varchar(16) NULL AFTER \`scope_level\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`assistant_deactivate_token\`
        MODIFY COLUMN \`resource\` varchar(64) NOT NULL,
        MODIFY COLUMN \`record_updated_at\` varchar(32) NULL,
        ADD COLUMN \`state_fingerprint\` char(64) NULL AFTER \`record_updated_at\`,
        ADD COLUMN \`payload_hash\` char(64) NULL AFTER \`state_fingerprint\`
    `)

    await queryRunner.query(`
      CREATE INDEX \`IX_audit_action_created\` ON \`audit_log\` (\`action\`, \`created_at\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX `IX_audit_action_created` ON `audit_log`')

    // Remove confirm-token rows whose nullable `record_updated_at` or wider `resource`
    // cannot fit in the pre-QVR-171 schema before restoring the narrower column definitions.
    await queryRunner.query(`
      DELETE FROM \`assistant_deactivate_token\`
      WHERE \`record_updated_at\` IS NULL
         OR \`state_fingerprint\` IS NOT NULL
         OR CHAR_LENGTH(\`resource\`) > 32
    `)

    await queryRunner.query(`
      ALTER TABLE \`assistant_deactivate_token\`
        DROP COLUMN \`payload_hash\`,
        DROP COLUMN \`state_fingerprint\`,
        MODIFY COLUMN \`record_updated_at\` varchar(32) NOT NULL,
        MODIFY COLUMN \`resource\` varchar(32) NOT NULL
    `)

    await queryRunner.query(`
      ALTER TABLE \`assistant_oauth_grant\`
        DROP COLUMN \`connector_kind\`
    `)

    await queryRunner.query('DROP TABLE `platform_job_run`')
  }
}
