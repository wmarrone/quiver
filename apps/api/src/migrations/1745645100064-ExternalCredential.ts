/**
 * Polymorphic external_credential + append-only external_credential_rotation.
 * Secrets live in AWS Secrets Manager; DB holds ARN + masked preview only.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class ExternalCredential1745645100064 implements MigrationInterface {
  name = 'ExternalCredential1745645100064'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`external_credential\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`host_type\` tinyint unsigned NOT NULL,
        \`host_id\` int NOT NULL,
        \`label\` varchar(255) NOT NULL,
        \`portal_url\` varchar(2048) NULL,
        \`username\` varchar(255) NULL,
        \`password_secret_arn\` varchar(2048) NULL,
        \`password_preview\` varchar(32) NOT NULL,
        \`password_rotated_at\` datetime(3) NULL,
        \`notes\` text NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_external_credential_slug\` (\`slug\`),
        KEY \`IX_external_credential_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_external_credential_host\` (\`org_id\`, \`host_type\`, \`host_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_external_credential_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`external_credential_rotation\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`external_credential_id\` int NOT NULL,
        \`rotated_at\` datetime(3) NOT NULL,
        \`rotated_by_user_id\` int NULL,
        \`password_preview\` varchar(32) NOT NULL,
        \`note\` varchar(2000) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        KEY \`IX_external_credential_rotation_cred_at\` (\`external_credential_id\`, \`rotated_at\`),
        CONSTRAINT \`FK_external_credential_rotation_cred\` FOREIGN KEY (\`external_credential_id\`) REFERENCES \`external_credential\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_external_credential_rotation_user\` FOREIGN KEY (\`rotated_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`external_credential_rotation\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`external_credential\``)
  }
}
