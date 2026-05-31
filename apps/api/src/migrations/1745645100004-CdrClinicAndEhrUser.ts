import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * CDR reference entities: vendor clinics and EHR user accounts (providers, staff).
 */
export class CdrClinicAndEhrUser1745645100004 implements MigrationInterface {
  name = 'CdrClinicAndEhrUser1745645100004'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_clinic\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(128) NULL,
        \`name\` varchar(255) NULL,
        \`address_line1\` varchar(255) NULL,
        \`address_line2\` varchar(255) NULL,
        \`city\` varchar(100) NULL,
        \`state\` varchar(100) NULL,
        \`country\` char(2) NULL,
        \`postal_code\` varchar(20) NULL,
        \`phone\` varchar(40) NULL,
        \`phone_type\` tinyint unsigned NULL,
        \`email\` varchar(320) NULL,
        \`ehr_updated_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_clinic_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_clinic_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_clinic_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_clinic_org_created\` (\`org_id\`, \`created_at\`),
        CONSTRAINT \`FK_cdr_clinic_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_clinic_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_ehr_user\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(128) NULL,
        \`given_name\` varchar(255) NULL,
        \`family_name\` varchar(255) NULL,
        \`full_name\` varchar(512) NULL,
        \`email\` varchar(320) NULL,
        \`phone\` varchar(40) NULL,
        \`title\` varchar(40) NULL,
        \`credentials\` varchar(120) NULL,
        \`role_code\` varchar(40) NULL,
        \`is_provider\` tinyint(1) NOT NULL DEFAULT 0,
        \`ehr_updated_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_ehr_user_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_ehr_user_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_ehr_user_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_ehr_user_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_ehr_user_org_is_provider\` (\`org_id\`, \`is_provider\`),
        CONSTRAINT \`FK_cdr_ehr_user_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_ehr_user_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_ehr_user\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_clinic\``)
  }
}
