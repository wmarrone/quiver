import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Project Suno Line Items CSV billing context onto invoice/line fact columns.
 */
export class CdrInvoiceBillingProjectionFields1745645100015 implements MigrationInterface {
  name = 'CdrInvoiceBillingProjectionFields1745645100015'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_invoice\`
        ADD COLUMN \`location_id\` int NULL AFTER \`patient_id\`,
        ADD COLUMN \`staff_ehr_user_id\` int NULL AFTER \`location_id\`,
        ADD COLUMN \`clinic_name\` varchar(255) NULL AFTER \`staff_ehr_user_id\`,
        ADD COLUMN \`staff_name\` varchar(255) NULL AFTER \`clinic_name\`,
        ADD COLUMN \`payment_source\` varchar(255) NULL AFTER \`status\`,
        ADD COLUMN \`payment_source_name\` varchar(255) NULL AFTER \`payment_source\`,
        ADD COLUMN \`managed_care_plan\` varchar(255) NULL AFTER \`payment_source_name\`,
        ADD COLUMN \`insurance_policy\` varchar(255) NULL AFTER \`managed_care_plan\`,
        ADD KEY \`IX_cdr_invoice_org_location\` (\`org_id\`, \`location_id\`),
        ADD KEY \`IX_cdr_invoice_org_staff\` (\`org_id\`, \`staff_ehr_user_id\`),
        ADD CONSTRAINT \`FK_cdr_invoice_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        ADD CONSTRAINT \`FK_cdr_invoice_staff_ehr_user\` FOREIGN KEY (\`staff_ehr_user_id\`) REFERENCES \`cdr_ehr_user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
    `)

    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        ADD COLUMN \`cpt_code\` varchar(64) NULL AFTER \`description\`,
        ADD COLUMN \`taxable\` tinyint(1) NULL AFTER \`total_amount_cents\`,
        ADD COLUMN \`tax_rate\` varchar(32) NULL AFTER \`taxable\`,
        ADD COLUMN \`taxable_amount_cents\` bigint NULL AFTER \`tax_rate\`,
        ADD COLUMN \`line_tax_cents\` bigint NULL AFTER \`taxable_amount_cents\`,
        ADD COLUMN \`cost_cents\` bigint NULL AFTER \`line_tax_cents\`,
        ADD COLUMN \`line_amount_paid_cents\` bigint NULL AFTER \`cost_cents\`,
        ADD COLUMN \`line_amount_adjusted_cents\` bigint NULL AFTER \`line_amount_paid_cents\`,
        ADD COLUMN \`line_amount_returned_cents\` bigint NULL AFTER \`line_amount_adjusted_cents\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        DROP COLUMN \`line_amount_returned_cents\`,
        DROP COLUMN \`line_amount_adjusted_cents\`,
        DROP COLUMN \`line_amount_paid_cents\`,
        DROP COLUMN \`cost_cents\`,
        DROP COLUMN \`line_tax_cents\`,
        DROP COLUMN \`taxable_amount_cents\`,
        DROP COLUMN \`tax_rate\`,
        DROP COLUMN \`taxable\`,
        DROP COLUMN \`cpt_code\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`cdr_invoice\`
        DROP FOREIGN KEY \`FK_cdr_invoice_staff_ehr_user\`,
        DROP FOREIGN KEY \`FK_cdr_invoice_location\`,
        DROP INDEX \`IX_cdr_invoice_org_staff\`,
        DROP INDEX \`IX_cdr_invoice_org_location\`,
        DROP COLUMN \`insurance_policy\`,
        DROP COLUMN \`managed_care_plan\`,
        DROP COLUMN \`payment_source_name\`,
        DROP COLUMN \`payment_source\`,
        DROP COLUMN \`staff_name\`,
        DROP COLUMN \`clinic_name\`,
        DROP COLUMN \`staff_ehr_user_id\`,
        DROP COLUMN \`location_id\`
    `)
  }
}
