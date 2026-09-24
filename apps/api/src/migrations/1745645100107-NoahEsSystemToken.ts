import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * System-token follow-up for FEAT-50 Increment-001.
 * OIDC nonce hash, stable AppConnection idempotency key, and operator last-failure code.
 */
export class NoahEsSystemToken1745645100107 implements MigrationInterface {
  name = 'NoahEsSystemToken1745645100107'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        ADD COLUMN \`last_failure_code\` varchar(64) NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_authorization_request\`
        ADD COLUMN \`oidc_nonce_hash\` varbinary(32) NULL,
        ADD COLUMN \`idempotency_key\` varchar(36) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_authorization_request\`
        DROP COLUMN \`idempotency_key\`,
        DROP COLUMN \`oidc_nonce_hash\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        DROP COLUMN \`last_failure_code\`
    `)
  }
}
