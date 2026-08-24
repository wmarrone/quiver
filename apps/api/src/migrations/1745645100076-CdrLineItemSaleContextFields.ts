import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Project sale-line context (return/exchange/delivery dates, serial, tier, referral)
 * onto `cdr_line_item` fact columns. CSV import fills all seven; Partner sale-items
 * harvest fills the three date fields only.
 */
export class CdrLineItemSaleContextFields1745645100076 implements MigrationInterface {
  name = 'CdrLineItemSaleContextFields1745645100076'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        ADD COLUMN \`returned_at\` datetime(3) NULL AFTER \`line_amount_returned_cents\`,
        ADD COLUMN \`exchanged_at\` datetime(3) NULL AFTER \`returned_at\`,
        ADD COLUMN \`delivered_at\` datetime(3) NULL AFTER \`exchanged_at\`,
        ADD COLUMN \`serial_number\` varchar(128) NULL AFTER \`delivered_at\`,
        ADD COLUMN \`tier\` varchar(64) NULL AFTER \`serial_number\`,
        ADD COLUMN \`referral_source\` varchar(255) NULL AFTER \`tier\`,
        ADD COLUMN \`sub_referral_source\` varchar(255) NULL AFTER \`referral_source\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        DROP COLUMN \`sub_referral_source\`,
        DROP COLUMN \`referral_source\`,
        DROP COLUMN \`tier\`,
        DROP COLUMN \`serial_number\`,
        DROP COLUMN \`delivered_at\`,
        DROP COLUMN \`exchanged_at\`,
        DROP COLUMN \`returned_at\`
    `)
  }
}
