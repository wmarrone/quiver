import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Resume cursor for Phase 6a catalog walks. A ~469k line_item file cannot
 * finish inside one tick if every retry re-streams from row 0.
 * `billing_remap_cursor_row = -1` means that file id is fully done.
 */
export class CdrBillingRemapCursor1745645100091 implements MigrationInterface {
  name = 'CdrBillingRemapCursor1745645100091'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        ADD \`billing_remap_cursor_file_id\` int NULL,
        ADD \`billing_remap_cursor_row\` int NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        DROP COLUMN \`billing_remap_cursor_row\`,
        DROP COLUMN \`billing_remap_cursor_file_id\`
    `)
  }
}
