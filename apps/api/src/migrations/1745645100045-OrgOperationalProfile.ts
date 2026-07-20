/**
 * Creates the 1:1 `org_operational_profile` table for practice-level operational attributes.
 * Contact FKs (owner / primary) use ON DELETE SET NULL.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class OrgOperationalProfile1745645100045 implements MigrationInterface {
  name = 'OrgOperationalProfile1745645100045'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`org_operational_profile\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`legal_names\` longtext NULL,
        \`dba_names\` longtext NULL,
        \`tax_id\` varchar(32) NULL,
        \`entity_structure\` tinyint unsigned NULL,
        \`year_founded\` smallint unsigned NULL,
        \`hq_address_line1\` varchar(255) NULL,
        \`hq_address_line2\` varchar(255) NULL,
        \`hq_city\` varchar(100) NULL,
        \`hq_state\` varchar(100) NULL,
        \`hq_postal_code\` varchar(20) NULL,
        \`hq_country\` varchar(2) NULL,
        \`acquisition_date\` date NULL,
        \`notes\` text NULL,
        \`owner_contact_id\` int NULL,
        \`primary_contact_id\` int NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_org_operational_profile_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_org_operational_profile_org\` (\`org_id\`),
        KEY \`IX_org_operational_profile_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_org_operational_profile_owner_contact\` (\`owner_contact_id\`),
        KEY \`IX_org_operational_profile_primary_contact\` (\`primary_contact_id\`),
        CONSTRAINT \`FK_org_operational_profile_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_org_operational_profile_owner_contact\` FOREIGN KEY (\`owner_contact_id\`) REFERENCES \`contact\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT \`FK_org_operational_profile_primary_contact\` FOREIGN KEY (\`primary_contact_id\`) REFERENCES \`contact\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`org_operational_profile\``)
  }
}
