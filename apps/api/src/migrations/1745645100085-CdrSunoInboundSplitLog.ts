import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Phase 2 split log: one row per inbound CSV, one row per practice file we wrote,
 * plus a single-row splitter lease.
 */
export class CdrSunoInboundSplitLog1745645100085 implements MigrationInterface {
  name = 'CdrSunoInboundSplitLog1745645100085'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_inbound_drop\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`source_bucket\` varchar(255) NOT NULL,
        \`source_key\` varchar(1024) NOT NULL,
        \`source_version_id\` varchar(255) NOT NULL,
        \`source_fingerprint\` char(64) NOT NULL,
        \`kind\` varchar(32) NOT NULL,
        \`delivery_id\` varchar(32) NULL,
        \`object_bytes\` bigint unsigned NOT NULL,
        \`row_count\` int unsigned NOT NULL,
        \`rows_unassigned\` int unsigned NOT NULL,
        \`rows_malformed\` int unsigned NOT NULL,
        \`practice_count\` int unsigned NOT NULL,
        \`status\` varchar(16) NOT NULL,
        \`failure_reason\` varchar(32) NULL,
        \`received_at\` datetime(3) NOT NULL,
        \`split_finished_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_inbound_drop_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_inbound_drop_fingerprint\` (\`source_fingerprint\`),
        KEY \`IX_cdr_inbound_drop_delivery\` (\`delivery_id\`),
        KEY \`IX_cdr_inbound_drop_received\` (\`received_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_inbound_file\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`drop_id\` int NOT NULL,
        \`suno_practice_id\` varchar(64) NOT NULL,
        \`kind\` varchar(32) NOT NULL,
        \`split_s3_key\` varchar(1024) NOT NULL,
        \`row_count\` int unsigned NOT NULL,
        \`min_source_updated_at\` datetime(3) NULL,
        \`max_source_updated_at\` datetime(3) NULL,
        \`status\` varchar(16) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_inbound_file_slug\` (\`slug\`),
        KEY \`IX_cdr_inbound_file_practice_kind\` (\`suno_practice_id\`, \`kind\`),
        CONSTRAINT \`FK_cdr_inbound_file_drop\` FOREIGN KEY (\`drop_id\`) REFERENCES \`cdr_inbound_drop\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_suno_split_lease\` (
        \`id\` tinyint NOT NULL,
        \`holder\` varchar(128) NOT NULL,
        \`acquired_at\` datetime(3) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      INSERT INTO \`cdr_suno_split_lease\` (\`id\`, \`holder\`, \`acquired_at\`, \`expires_at\`)
      VALUES (1, '', '1970-01-01 00:00:00.000', '1970-01-01 00:00:00.000')
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`cdr_inbound_file\``)
    await queryRunner.query(`DROP TABLE \`cdr_inbound_drop\``)
    await queryRunner.query(`DROP TABLE \`cdr_suno_split_lease\``)
  }
}
