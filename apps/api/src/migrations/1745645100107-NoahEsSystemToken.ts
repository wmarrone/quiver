import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * System-token follow-up for FEAT-50 Increment-001.
 * Operator last-failure code. The idempotency key is created with the request table.
 */
export class NoahEsSystemToken1745645100107 implements MigrationInterface {
  name = 'NoahEsSystemToken1745645100107'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        ADD COLUMN \`last_failure_code\` varchar(64) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        DROP COLUMN \`last_failure_code\`
    `)
  }
}
