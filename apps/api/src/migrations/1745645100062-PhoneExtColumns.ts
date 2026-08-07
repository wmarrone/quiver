/**
 * @migration-contract: phone_ext_columns
 * Adds `phone_ext` (varchar(10) NULL) to location, contact, and vendor so
 * E.164 phone numbers can store extensions separately. No fax_ext — fax lines
 * do not carry extensions. No phone column width change (E.164 fits existing
 * varchar widths).
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class PhoneExtColumns1745645100062 implements MigrationInterface {
  name = 'PhoneExtColumns1745645100062'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\`
        ADD COLUMN \`phone_ext\` varchar(10) NULL AFTER \`phone\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`contact\`
        ADD COLUMN \`phone_ext\` varchar(10) NULL AFTER \`phone\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`vendor\`
        ADD COLUMN \`phone_ext\` varchar(10) NULL AFTER \`phone\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\` DROP COLUMN \`phone_ext\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`contact\` DROP COLUMN \`phone_ext\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`vendor\` DROP COLUMN \`phone_ext\`
    `)
  }
}
