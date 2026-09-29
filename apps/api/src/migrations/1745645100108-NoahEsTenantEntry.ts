import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: contract
 * @migration-contract: FEAT-50
 *
 * Operator tenant entry for FEAT-50 Increment-001.
 * Drops the interactive HIMSA sign-in columns added in 1745645100106.
 * `claimed_tenant_id` is additive. `idempotency_key` widens from 36 to 128.
 * The public approval link is later.
 */
export class NoahEsTenantEntry1745645100108 implements MigrationInterface {
  name = 'NoahEsTenantEntry1745645100108'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        ADD COLUMN \`claimed_tenant_id\` varchar(36) NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_authorization_request\`
        DROP INDEX \`IX_noah_es_auth_req_state_hash\`,
        DROP COLUMN \`oidc_state_hash\`,
        DROP COLUMN \`oidc_state_expires_at\`,
        DROP COLUMN \`oidc_nonce_hash\`,
        DROP COLUMN \`pkce_verifier_ciphertext\`,
        MODIFY COLUMN \`idempotency_key\` varchar(128) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_authorization_request\`
        ADD COLUMN \`oidc_state_hash\` varbinary(32) NULL,
        ADD COLUMN \`oidc_state_expires_at\` datetime(3) NULL,
        ADD COLUMN \`oidc_nonce_hash\` varbinary(32) NULL,
        ADD COLUMN \`pkce_verifier_ciphertext\` text NULL,
        MODIFY COLUMN \`idempotency_key\` varchar(36) NULL,
        ADD KEY \`IX_noah_es_auth_req_state_hash\` (\`oidc_state_hash\`)
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        DROP COLUMN \`claimed_tenant_id\`
    `)
  }
}
