/**
 * @migration-contract: add_org_scoped_secret_ciphertext
 *
 * Expand step for the org-scoped secret migration off AWS Secrets Manager onto
 * `EncryptedFieldService` (ADR-0005). Adds one nullable ciphertext column per
 * secret; the matching ARN columns are dropped by
 * `DropOrgScopedSecretArns1745645100074`, which runs in the same deploy. The old
 * Secrets Manager values are not copied forward — see the re-entry checklist in
 * docs/secrets-and-encryption.md.
 *
 * `TEXT`, not the ARN's `varchar(2048)`: KMS ciphertext grows with its plaintext
 * and `v1:` + base64 adds another third, so a 2 KB bearer token overflows 2048.
 * See docs/secrets-and-encryption.md.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class AddOrgScopedSecretCiphertext1745645100073 implements MigrationInterface {
  name = 'AddOrgScopedSecretCiphertext1745645100073'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`external_credential\`
        ADD COLUMN \`password_ciphertext\` text NULL AFTER \`password_secret_arn\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        ADD COLUMN \`bearer_token_ciphertext\` text NULL AFTER \`bearer_token_secret_arn\`
    `)
    // Entity no longer maps bearer_token_secret_arn, so inserts between expand
    // and contract would fail against NOT NULL with no default. Making it
    // nullable keeps the expand step N-1 safe (migration-lint allows this).
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        MODIFY COLUMN \`bearer_token_secret_arn\` varchar(2048) NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`auth_domain\`
        ADD COLUMN \`oidc_client_secret_ciphertext\` text NULL AFTER \`provider_config\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`auth_domain\` DROP COLUMN \`oidc_client_secret_ciphertext\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        MODIFY COLUMN \`bearer_token_secret_arn\` varchar(2048) NOT NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\` DROP COLUMN \`bearer_token_ciphertext\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`external_credential\` DROP COLUMN \`password_ciphertext\`
    `)
  }
}
