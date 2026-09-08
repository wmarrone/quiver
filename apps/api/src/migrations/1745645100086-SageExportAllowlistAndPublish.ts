import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Phase 2c: Sage-export allowlist (soft-delete), publish log, and publisher lease.
 */
export class SageExportAllowlistAndPublish1745645100086 implements MigrationInterface {
  name = 'SageExportAllowlistAndPublish1745645100086'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`sage_export_allowlist_entry\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`created_by_user_id\` int NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`deleted_at\` datetime(3) NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_sage_export_allowlist_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_sage_export_allowlist_org\` (\`org_id\`),
        CONSTRAINT \`FK_sage_export_allowlist_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_sage_export_allowlist_user\` FOREIGN KEY (\`created_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`sage_export_publish\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`night_key\` char(10) NOT NULL,
        \`kind\` varchar(32) NOT NULL,
        \`outbound_key\` varchar(1024) NOT NULL,
        \`source_fingerprint\` char(64) NOT NULL,
        \`row_count\` int unsigned NOT NULL,
        \`published_at\` datetime(3) NOT NULL,
        \`status\` varchar(16) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_sage_export_publish_slug\` (\`slug\`),
        KEY \`IX_sage_export_publish_night_kind\` (\`night_key\`, \`kind\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`sage_export_publish_lease\` (
        \`id\` tinyint NOT NULL,
        \`holder\` varchar(128) NOT NULL,
        \`acquired_at\` datetime(3) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      INSERT INTO \`sage_export_publish_lease\` (\`id\`, \`holder\`, \`acquired_at\`, \`expires_at\`)
      VALUES (1, '', '1970-01-01 00:00:00.000', '1970-01-01 00:00:00.000')
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`sage_export_publish_lease\``)
    await queryRunner.query(`DROP TABLE \`sage_export_publish\``)
    await queryRunner.query(`DROP TABLE \`sage_export_allowlist_entry\``)
  }
}
