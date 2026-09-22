import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Live patient_report headers exceed varchar(1024). Persist the full inbound
 * header (column names only) so a patient drop can commit after slices write.
 */
export class CdrInboundDropHeaderLineText1745645100093 implements MigrationInterface {
  name = 'CdrInboundDropHeaderLineText1745645100093'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_inbound_drop\`
        MODIFY \`header_line\` text NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_inbound_drop\`
        MODIFY \`header_line\` varchar(1024) NULL
    `)
  }
}
