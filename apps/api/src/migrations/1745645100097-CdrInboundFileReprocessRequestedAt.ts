import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CdrInboundFileReprocessRequestedAt1745645100097 implements MigrationInterface {
  name = 'CdrInboundFileReprocessRequestedAt1745645100097'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_inbound_file\`
        ADD \`reprocess_requested_at\` datetime(3) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_inbound_file\`
        DROP COLUMN \`reprocess_requested_at\`
    `)
  }
}
