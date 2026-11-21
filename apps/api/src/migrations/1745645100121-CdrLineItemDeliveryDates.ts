import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: expand
 *
 * Range scans for delivered, returned, and exchanged lines. Expand only.
 * A human runs EXPLAIN on the test database after this deploys.
 */
export class CdrLineItemDeliveryDates1745645100121 implements MigrationInterface {
  name = 'CdrLineItemDeliveryDates1745645100121'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_line_item_org_delivered\`
        ON \`cdr_line_item\` (\`org_id\`, \`delivered_at\`)
    `)
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_line_item_org_returned\`
        ON \`cdr_line_item\` (\`org_id\`, \`returned_at\`)
    `)
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_line_item_org_exchanged\`
        ON \`cdr_line_item\` (\`org_id\`, \`exchanged_at\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX `IX_cdr_line_item_org_exchanged` ON `cdr_line_item`')
    await queryRunner.query('DROP INDEX `IX_cdr_line_item_org_returned` ON `cdr_line_item`')
    await queryRunner.query('DROP INDEX `IX_cdr_line_item_org_delivered` ON `cdr_line_item`')
  }
}
