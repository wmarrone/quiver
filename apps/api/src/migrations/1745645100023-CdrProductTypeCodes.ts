/**
 * @migration-contract: unified_product_type_codes
 * @migration-phase: contract
 * @released-with: unified-product-type-codes
 *   Replaces `cdr_patient_device.type`/`subtype` (tinyint) and
 *   `cdr_line_item.type`/`subtype` (varchar) with shared `type_code`/`subtype_code`
 *   (char 4). Ingest, API, and UI in the same release read/write the new columns;
 *   one-off backfill from `cdr_source_capture.raw_payload` runs after deploy.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Replace numeric/varchar product type columns with shared 4-char type_code/subtype_code.
 */
export class CdrProductTypeCodes1745645100023 implements MigrationInterface {
  name = 'CdrProductTypeCodes1745645100023'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_device\`
        DROP COLUMN \`subtype\`,
        DROP COLUMN \`type\`,
        ADD COLUMN \`type_code\` char(4) NULL AFTER \`ear\`,
        ADD COLUMN \`subtype_code\` char(4) NULL AFTER \`type_code\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        DROP COLUMN \`subtype\`,
        DROP COLUMN \`type\`,
        ADD COLUMN \`type_code\` char(4) NULL AFTER \`description\`,
        ADD COLUMN \`subtype_code\` char(4) NULL AFTER \`type_code\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        DROP COLUMN \`subtype_code\`,
        DROP COLUMN \`type_code\`,
        ADD COLUMN \`type\` varchar(64) NULL AFTER \`description\`,
        ADD COLUMN \`subtype\` varchar(64) NULL AFTER \`type\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_device\`
        DROP COLUMN \`subtype_code\`,
        DROP COLUMN \`type_code\`,
        ADD COLUMN \`type\` tinyint unsigned NULL AFTER \`ear\`,
        ADD COLUMN \`subtype\` tinyint unsigned NULL AFTER \`type\`
    `)
  }
}
