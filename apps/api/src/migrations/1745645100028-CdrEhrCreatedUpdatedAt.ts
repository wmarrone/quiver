import type { MigrationInterface, QueryRunner } from 'typeorm'

const TABLES_WITH_CREATED_ONLY = [
  'cdr_patient',
  'cdr_patient_policy',
  'location',
  'cdr_ehr_user',
  'cdr_appointment_type',
  'cdr_visit',
] as const

const TABLES_WITH_CREATED_AND_UPDATED = [
  'cdr_patient_device',
  'cdr_patient_measure',
  'cdr_invoice',
  'cdr_line_item',
  'cdr_payment',
] as const

export class CdrEhrCreatedUpdatedAt1745645100028 implements MigrationInterface {
  name = 'CdrEhrCreatedUpdatedAt1745645100028'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES_WITH_CREATED_ONLY) {
      await queryRunner.query(`
        ALTER TABLE \`${table}\`
          ADD COLUMN \`ehr_created_at\` datetime(3) NULL AFTER \`ehr_updated_at\`
      `)
    }

    for (const table of TABLES_WITH_CREATED_AND_UPDATED) {
      await queryRunner.query(`
        ALTER TABLE \`${table}\`
          ADD COLUMN \`ehr_created_at\` datetime(3) NULL AFTER \`deactivated_at\`,
          ADD COLUMN \`ehr_updated_at\` datetime(3) NULL AFTER \`ehr_created_at\`
      `)
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES_WITH_CREATED_ONLY) {
      await queryRunner.query(`
        ALTER TABLE \`${table}\`
          DROP COLUMN \`ehr_created_at\`
      `)
    }

    for (const table of TABLES_WITH_CREATED_AND_UPDATED) {
      await queryRunner.query(`
        ALTER TABLE \`${table}\`
          DROP COLUMN \`ehr_updated_at\`,
          DROP COLUMN \`ehr_created_at\`
      `)
    }
  }
}
