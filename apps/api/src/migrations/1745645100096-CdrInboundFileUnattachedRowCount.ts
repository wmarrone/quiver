import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CdrInboundFileUnattachedRowCount1745645100096 implements MigrationInterface {
  name = 'CdrInboundFileUnattachedRowCount1745645100096'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_inbound_file\`
        ADD \`unattached_row_count\` int unsigned NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_inbound_file\`
        DROP COLUMN \`unattached_row_count\`
    `)
  }
}
