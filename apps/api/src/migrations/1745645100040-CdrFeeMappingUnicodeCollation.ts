import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Align cdr_fee_mapping with cdr_line_item collation so description joins work.
 * Fresh installs get utf8mb4_unicode_ci from 0039; this converts DBs that already ran 0039.
 */
export class CdrFeeMappingUnicodeCollation1745645100040 implements MigrationInterface {
  name = 'CdrFeeMappingUnicodeCollation1745645100040'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_fee_mapping\`
        CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_fee_mapping\`
        CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci
    `)
  }
}
