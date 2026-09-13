import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CdrPatientDeviceHearingAidFeed1745645100095 implements MigrationInterface {
  name = 'CdrPatientDeviceHearingAidFeed1745645100095'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_device\`
        ADD \`has_sale\` tinyint NULL,
        ADD \`is_in_use\` tinyint NULL,
        ADD \`is_active\` tinyint NULL,
        ADD \`discarded_at\` datetime(3) NULL,
        ADD \`invoice_id\` bigint NULL,
        ADD \`line_item_id\` bigint NULL,
        ADD KEY \`IX_cdr_patient_device_org_invoice\` (\`org_id\`, \`invoice_id\`),
        ADD KEY \`IX_cdr_patient_device_org_line_item\` (\`org_id\`, \`line_item_id\`),
        ADD CONSTRAINT \`FK_cdr_patient_device_invoice\`
          FOREIGN KEY (\`invoice_id\`) REFERENCES \`cdr_invoice\` (\`id\`)
          ON DELETE SET NULL ON UPDATE CASCADE,
        ADD CONSTRAINT \`FK_cdr_patient_device_line_item\`
          FOREIGN KEY (\`line_item_id\`) REFERENCES \`cdr_line_item\` (\`id\`)
          ON DELETE SET NULL ON UPDATE CASCADE
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_device\`
        DROP FOREIGN KEY \`FK_cdr_patient_device_invoice\`,
        DROP FOREIGN KEY \`FK_cdr_patient_device_line_item\`,
        DROP KEY \`IX_cdr_patient_device_org_invoice\`,
        DROP KEY \`IX_cdr_patient_device_org_line_item\`,
        DROP COLUMN \`has_sale\`,
        DROP COLUMN \`is_in_use\`,
        DROP COLUMN \`is_active\`,
        DROP COLUMN \`discarded_at\`,
        DROP COLUMN \`invoice_id\`,
        DROP COLUMN \`line_item_id\`
    `)
  }
}
