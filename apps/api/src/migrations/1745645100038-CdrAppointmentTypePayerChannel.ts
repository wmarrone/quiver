import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Orthogonal TPA vs private-pay channel on clinic appointment types. */
export class CdrAppointmentTypePayerChannel1745645100038 implements MigrationInterface {
  name = 'CdrAppointmentTypePayerChannel1745645100038'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_appointment_type\`
        ADD COLUMN \`payer_channel\` varchar(20) NULL AFTER \`quiver_appointment_type_key\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_appointment_type\` DROP COLUMN \`payer_channel\`
    `)
  }
}
