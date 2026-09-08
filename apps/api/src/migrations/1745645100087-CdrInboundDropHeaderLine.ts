import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Persist the inbound CSV header so Sage can Put a header-only receipt without Get of split/BA objects. */
export class CdrInboundDropHeaderLine1745645100087 implements MigrationInterface {
  name = 'CdrInboundDropHeaderLine1745645100087'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_inbound_drop\`
        ADD \`header_line\` varchar(1024) NULL,
        ADD \`header_newline\` varchar(2) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_inbound_drop\`
        DROP COLUMN \`header_newline\`,
        DROP COLUMN \`header_line\`
    `)
  }
}
