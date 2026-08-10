/**
 * @migration-contract: operational_money_to_cents
 * @migration-phase: contract
 * Replaces operational money columns (`equipment.purchase_cost` /
 * `current_value`, `vendor_contract.amount`) from `decimal(12,2)` dollars with
 * `bigint` integer cents, matching the CDR money convention. No backfill —
 * existing rows are treated as disposable local/dev data. The `DROP COLUMN`
 * statements are intentional contract-phase DDL: the app no longer reads or
 * writes the legacy dollar columns.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class OperationalMoneyToCents1745645100061 implements MigrationInterface {
  name = 'OperationalMoneyToCents1745645100061'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`equipment\`
        DROP COLUMN \`purchase_cost\`,
        DROP COLUMN \`current_value\`,
        ADD COLUMN \`purchase_cost_cents\` bigint NULL AFTER \`serial_number\`,
        ADD COLUMN \`current_value_cents\` bigint NULL AFTER \`purchase_cost_cents\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`vendor_contract\`
        DROP COLUMN \`amount\`,
        ADD COLUMN \`amount_cents\` bigint NULL AFTER \`description\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`equipment\`
        DROP COLUMN \`purchase_cost_cents\`,
        DROP COLUMN \`current_value_cents\`,
        ADD COLUMN \`purchase_cost\` decimal(12,2) NULL AFTER \`serial_number\`,
        ADD COLUMN \`current_value\` decimal(12,2) NULL AFTER \`purchase_cost\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`vendor_contract\`
        DROP COLUMN \`amount_cents\`,
        ADD COLUMN \`amount\` decimal(12,2) NULL AFTER \`description\`
    `)
  }
}
