import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Phase 6 billing chain: feed-owned invoice/line/payment columns, cdr_adjustment,
 * legacy_ehr_id for 6a remap, and org_ehr_connection.billing_ids_remapped_at.
 */
export class CdrBillingFeedAndRemap1745645100090 implements MigrationInterface {
  name = 'CdrBillingFeedAndRemap1745645100090'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_invoice\`
        ADD \`claim_status\` varchar(64) NULL,
        ADD \`visit_id\` bigint NULL,
        ADD \`referral_source\` varchar(255) NULL,
        ADD \`sub_referral_source\` varchar(255) NULL,
        ADD \`created_by_name\` varchar(255) NULL,
        ADD KEY \`IX_cdr_invoice_org_visit\` (\`org_id\`, \`visit_id\`),
        ADD CONSTRAINT \`FK_cdr_invoice_visit\`
          FOREIGN KEY (\`visit_id\`) REFERENCES \`cdr_visit\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE CASCADE
    `)

    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        ADD \`item_type\` varchar(64) NULL,
        ADD \`item_subtype\` varchar(64) NULL,
        ADD \`manufacturer_warranty_expiration\` date NULL,
        ADD \`loss_and_damage_warranty_expiration\` date NULL,
        ADD \`assigned_tags\` text NULL,
        ADD \`legacy_ehr_id\` varchar(255) NULL,
        ADD KEY \`IX_cdr_line_item_org_legacy_ehr\` (\`org_id\`, \`legacy_ehr_id\`)
    `)

    await queryRunner.query(`
      ALTER TABLE \`cdr_payment\`
        ADD \`refund_reason\` varchar(255) NULL,
        ADD \`refunded_to\` varchar(255) NULL,
        ADD \`region\` varchar(64) NULL,
        ADD \`payment_reference\` varchar(255) NULL,
        ADD \`description\` text NULL,
        ADD \`legacy_ehr_id\` varchar(255) NULL,
        ADD KEY \`IX_cdr_payment_org_legacy_ehr\` (\`org_id\`, \`legacy_ehr_id\`)
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_adjustment\` (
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
        \`adjusted_at\` datetime(3) NULL,
        \`amount_cents\` bigint NULL,
        \`adjustment_type\` varchar(64) NULL,
        \`description\` text NULL,
        \`insurer\` varchar(255) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`ehr_created_at\` datetime(3) NULL,
        \`ehr_updated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_adjustment_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_adjustment_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_adjustment_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_adjustment_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_adjustment_patient\` (\`org_id\`, \`patient_id\`),
        KEY \`IX_cdr_adjustment_invoice\` (\`org_id\`, \`invoice_id\`),
        KEY \`IX_cdr_adjustment_line_item\` (\`org_id\`, \`line_item_id\`),
        KEY \`IX_cdr_adjustment_org_adjusted_at\` (\`org_id\`, \`adjusted_at\`),
        CONSTRAINT \`FK_cdr_adjustment_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_adjustment_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_adjustment_invoice\` FOREIGN KEY (\`invoice_id\`) REFERENCES \`cdr_invoice\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_adjustment_line_item\` FOREIGN KEY (\`line_item_id\`) REFERENCES \`cdr_line_item\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_adjustment_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_adjustment_staff_ehr_user\` FOREIGN KEY (\`staff_ehr_user_id\`) REFERENCES \`cdr_ehr_user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_adjustment_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        ADD \`billing_ids_remapped_at\` datetime(3) NULL
        COMMENT 'Set when Phase 6a catalog walk finished (including no-op). Null means remap is still pending.'
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        DROP COLUMN \`billing_ids_remapped_at\`
    `)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_adjustment\``)
    await queryRunner.query(`
      ALTER TABLE \`cdr_payment\`
        DROP KEY \`IX_cdr_payment_org_legacy_ehr\`,
        DROP COLUMN \`legacy_ehr_id\`,
        DROP COLUMN \`description\`,
        DROP COLUMN \`payment_reference\`,
        DROP COLUMN \`region\`,
        DROP COLUMN \`refunded_to\`,
        DROP COLUMN \`refund_reason\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        DROP KEY \`IX_cdr_line_item_org_legacy_ehr\`,
        DROP COLUMN \`legacy_ehr_id\`,
        DROP COLUMN \`assigned_tags\`,
        DROP COLUMN \`loss_and_damage_warranty_expiration\`,
        DROP COLUMN \`manufacturer_warranty_expiration\`,
        DROP COLUMN \`item_subtype\`,
        DROP COLUMN \`item_type\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_invoice\`
        DROP FOREIGN KEY \`FK_cdr_invoice_visit\`,
        DROP KEY \`IX_cdr_invoice_org_visit\`,
        DROP COLUMN \`created_by_name\`,
        DROP COLUMN \`sub_referral_source\`,
        DROP COLUMN \`referral_source\`,
        DROP COLUMN \`visit_id\`,
        DROP COLUMN \`claim_status\`
    `)
  }
}
