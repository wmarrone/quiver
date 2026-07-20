/**
 * Creates org-scoped `vendor_contract` and `ops_license` tables plus
 * practice-scope applies-to join tables `vendor_contract_location` and
 * `ops_license_location`. Contact FKs use ON DELETE SET NULL; vendor/location/org
 * FKs use ON DELETE RESTRICT.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class VendorContractAndOpsLicense1745645100047 implements MigrationInterface {
  name = 'VendorContractAndOpsLicense1745645100047'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`vendor_contract\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`scope\` tinyint unsigned NOT NULL,
        \`location_id\` int NULL,
        \`vendor_id\` int NOT NULL,
        \`contract_type\` tinyint unsigned NOT NULL,
        \`insurance_type\` tinyint unsigned NULL,
        \`description\` text NULL,
        \`amount\` decimal(12,2) NULL,
        \`billing_frequency\` tinyint unsigned NULL,
        \`start_date\` date NULL,
        \`end_date\` date NULL,
        \`renewal_date\` date NULL,
        \`auto_renew\` tinyint(1) NOT NULL DEFAULT 0,
        \`cancellation_notice_days\` int NULL,
        \`account_number\` varchar(255) NULL,
        \`contact_id\` int NULL,
        \`portal_url\` varchar(2048) NULL,
        \`status\` tinyint unsigned NULL,
        \`notes\` text NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_vendor_contract_slug\` (\`slug\`),
        KEY \`IX_vendor_contract_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_vendor_contract_vendor\` (\`vendor_id\`),
        KEY \`IX_vendor_contract_location\` (\`location_id\`),
        KEY \`IX_vendor_contract_contact\` (\`contact_id\`),
        CONSTRAINT \`FK_vendor_contract_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_vendor_contract_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_vendor_contract_vendor\` FOREIGN KEY (\`vendor_id\`) REFERENCES \`vendor\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_vendor_contract_contact\` FOREIGN KEY (\`contact_id\`) REFERENCES \`contact\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`vendor_contract_location\` (
        \`vendor_contract_id\` int NOT NULL,
        \`location_id\` int NOT NULL,
        PRIMARY KEY (\`vendor_contract_id\`, \`location_id\`),
        KEY \`IX_vendor_contract_location_location\` (\`location_id\`),
        CONSTRAINT \`FK_vendor_contract_location_contract\` FOREIGN KEY (\`vendor_contract_id\`) REFERENCES \`vendor_contract\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_vendor_contract_location_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`ops_license\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`scope\` tinyint unsigned NOT NULL,
        \`location_id\` int NULL,
        \`license_type\` tinyint unsigned NOT NULL,
        \`issuing_authority\` varchar(255) NULL,
        \`license_number\` varchar(255) NOT NULL,
        \`issued_date\` date NULL,
        \`expiration_date\` date NULL,
        \`renewal_date\` date NULL,
        \`status\` tinyint unsigned NULL,
        \`contact_id\` int NULL,
        \`portal_url\` varchar(2048) NULL,
        \`notes\` text NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_ops_license_slug\` (\`slug\`),
        KEY \`IX_ops_license_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_ops_license_location\` (\`location_id\`),
        KEY \`IX_ops_license_contact\` (\`contact_id\`),
        CONSTRAINT \`FK_ops_license_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_ops_license_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_ops_license_contact\` FOREIGN KEY (\`contact_id\`) REFERENCES \`contact\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`ops_license_location\` (
        \`ops_license_id\` int NOT NULL,
        \`location_id\` int NOT NULL,
        PRIMARY KEY (\`ops_license_id\`, \`location_id\`),
        KEY \`IX_ops_license_location_location\` (\`location_id\`),
        CONSTRAINT \`FK_ops_license_location_license\` FOREIGN KEY (\`ops_license_id\`) REFERENCES \`ops_license\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_ops_license_location_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`ops_license_location\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`ops_license\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`vendor_contract_location\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`vendor_contract\``)
  }
}
