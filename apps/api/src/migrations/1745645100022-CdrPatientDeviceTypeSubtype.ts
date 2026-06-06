import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Add Suno device product type/subtype columns to cdr_patient_device.
 */
export class CdrPatientDeviceTypeSubtype1745645100022 implements MigrationInterface {
  name = 'CdrPatientDeviceTypeSubtype1745645100022'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_device\`
        ADD COLUMN \`type\` tinyint unsigned NULL AFTER \`ear\`,
        ADD COLUMN \`subtype\` tinyint unsigned NULL AFTER \`type\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_device\`
        DROP COLUMN \`subtype\`,
        DROP COLUMN \`type\`
    `)
  }
}
