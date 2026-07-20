/**
 * Creates org-owned `contact` and `vendor` master-data tables for IWMS operations.
 * Vendor may optionally reference a default contact (SET NULL on contact delete).
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class ContactsAndVendors1745645100043 implements MigrationInterface {
  name = 'ContactsAndVendors1745645100043'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`contact\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`name\` varchar(255) NOT NULL,
        \`email\` varchar(320) NULL,
        \`phone\` varchar(40) NULL,
        \`title\` varchar(255) NULL,
        \`notes\` text NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_contact_slug\` (\`slug\`),
        KEY \`IX_contact_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_contact_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`vendor\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`name\` varchar(255) NOT NULL,
        \`website\` varchar(512) NULL,
        \`phone\` varchar(40) NULL,
        \`address_line1\` varchar(255) NULL,
        \`address_line2\` varchar(255) NULL,
        \`city\` varchar(100) NULL,
        \`state\` varchar(100) NULL,
        \`postal_code\` varchar(20) NULL,
        \`country\` varchar(2) NULL,
        \`notes\` text NULL,
        \`default_contact_id\` int NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_vendor_slug\` (\`slug\`),
        KEY \`IX_vendor_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_vendor_default_contact\` (\`default_contact_id\`),
        CONSTRAINT \`FK_vendor_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_vendor_default_contact\` FOREIGN KEY (\`default_contact_id\`) REFERENCES \`contact\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`vendor\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`contact\``)
  }
}
