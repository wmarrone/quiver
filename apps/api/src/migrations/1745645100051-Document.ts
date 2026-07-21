/**
 * Creates org-scoped polymorphic `document` table for operational reference files in S3.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class Document1745645100051 implements MigrationInterface {
  name = 'Document1745645100051'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`document\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`host_type\` tinyint unsigned NOT NULL,
        \`host_id\` int NOT NULL,
        \`document_type\` tinyint unsigned NOT NULL,
        \`title\` varchar(255) NOT NULL,
        \`file_name\` varchar(255) NOT NULL,
        \`content_type\` varchar(127) NOT NULL,
        \`byte_size\` bigint NULL,
        \`storage_key\` varchar(512) NOT NULL,
        \`status\` tinyint unsigned NOT NULL,
        \`uploaded_by_user_id\` int NULL,
        \`notes\` text NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_document_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_document_storage_key\` (\`storage_key\`),
        KEY \`IX_document_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_document_host\` (\`org_id\`, \`host_type\`, \`host_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_document_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_document_uploaded_by_user\` FOREIGN KEY (\`uploaded_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`document\``)
  }
}
