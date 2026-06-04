import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * CDR phase 2d: payments from Suno Payments CSV + line-item type/subtype for payment linking.
 */
export class CdrPayment1745645100016 implements MigrationInterface {
  name = 'CdrPayment1745645100016'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        ADD COLUMN \`type\` varchar(64) NULL AFTER \`description\`,
        ADD COLUMN \`subtype\` varchar(64) NULL AFTER \`type\`
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_payment\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`patient_id\` int NOT NULL,
        \`invoice_id\` bigint NULL,
        \`line_item_id\` bigint NULL,
        \`location_id\` int NULL,
        \`staff_ehr_user_id\` int NULL,
        \`clinic_name\` varchar(255) NULL,
        \`staff_name\` varchar(255) NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(255) NULL,
        \`paid_at\` datetime(3) NULL,
        \`amount_cents\` bigint NULL,
        \`transaction_type\` varchar(32) NULL,
        \`payment_method\` varchar(64) NULL,
        \`payer_type\` varchar(64) NULL,
        \`insurer\` varchar(255) NULL,
        \`managed_care_plan\` varchar(255) NULL,
        \`charge_id\` varchar(255) NULL,
        \`sale_taxable_total_cents\` bigint NULL,
        \`sale_non_taxable_total_cents\` bigint NULL,
        \`sale_total_tax_cents\` bigint NULL,
        \`sale_total_cents\` bigint NULL,
        \`sale_returns_total_cents\` bigint NULL,
        \`sale_unpaid_total_tax_remaining_cents\` bigint NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_payment_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_payment_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_payment_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_payment_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_payment_patient\` (\`org_id\`, \`patient_id\`),
        KEY \`IX_cdr_payment_invoice\` (\`org_id\`, \`invoice_id\`),
        KEY \`IX_cdr_payment_line_item\` (\`org_id\`, \`line_item_id\`),
        KEY \`IX_cdr_payment_org_paid_at\` (\`org_id\`, \`paid_at\`),
        CONSTRAINT \`FK_cdr_payment_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_payment_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_payment_invoice\` FOREIGN KEY (\`invoice_id\`) REFERENCES \`cdr_invoice\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_payment_line_item\` FOREIGN KEY (\`line_item_id\`) REFERENCES \`cdr_line_item\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_payment_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_payment_staff_ehr_user\` FOREIGN KEY (\`staff_ehr_user_id\`) REFERENCES \`cdr_ehr_user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_payment_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_payment\``)
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        DROP COLUMN \`subtype\`,
        DROP COLUMN \`type\`
    `)
  }
}
