import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * CDR phase 2 (remaining): billing tables only.
 *
 * `cdr_patient_device` activated in `1745645100010-CdrPatientDevice`.
 * `cdr_patient_measure` activated in `1745645100011-CdrPatientMeasure`.
 * `cdr_visit` and `cdr_appointment_type` activated in `1745645100008`.
 *
 * Requires phase 1: `1745645100001-CdrInitialSchema` (provenance + patient + policy).
 */
export class CdrClinicalEntitiesPhase21745645100004 implements MigrationInterface {
  name = 'CdrClinicalEntitiesPhase21745645100004'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_invoice\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`patient_id\` int NOT NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(255) NULL,
        \`issued_at\` datetime(3) NULL,
        \`total_amount_cents\` bigint NULL,
        \`currency\` char(3) NOT NULL DEFAULT 'USD',
        \`status\` varchar(20) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_invoice_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_invoice_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_invoice_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_invoice_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_invoice_patient\` (\`org_id\`, \`patient_id\`),
        CONSTRAINT \`FK_cdr_invoice_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_invoice_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_invoice_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_line_item\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`invoice_id\` bigint NOT NULL,
        \`source_capture_id\` bigint NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(255) NULL,
        \`description\` varchar(255) NULL,
        \`quantity\` decimal(12,3) NULL,
        \`unit_amount_cents\` bigint NULL,
        \`total_amount_cents\` bigint NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_line_item_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_line_item_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_line_item_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_line_item_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_line_item_invoice\` (\`org_id\`, \`invoice_id\`),
        CONSTRAINT \`FK_cdr_line_item_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_line_item_invoice\` FOREIGN KEY (\`invoice_id\`) REFERENCES \`cdr_invoice\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_line_item_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_line_item\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_invoice\``)
  }
}
