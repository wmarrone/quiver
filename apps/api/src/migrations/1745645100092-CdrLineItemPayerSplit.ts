import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Phase 7 payer split: API-owned responsibility and billable on cdr_line_item.
 * Feed must not project these columns.
 */
export class CdrLineItemPayerSplit1745645100092 implements MigrationInterface {
  name = 'CdrLineItemPayerSplit1745645100092'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        ADD \`patient_responsibility_cents\` bigint NULL,
        ADD \`insurer_responsibility_cents\` bigint NULL,
        ADD \`billable\` tinyint(1) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        DROP COLUMN \`billable\`,
        DROP COLUMN \`insurer_responsibility_cents\`,
        DROP COLUMN \`patient_responsibility_cents\`
    `)
  }
}
