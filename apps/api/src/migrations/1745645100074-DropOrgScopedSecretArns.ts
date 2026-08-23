/**
 * @migration-phase: contract
 * @migration-contract: adr-0005-org-scoped-secrets
 *
 * Contract step for the org-scoped secret migration (ADR-0005). Drops the three
 * Secrets Manager pointers now that the values live in `*_ciphertext` columns.
 *
 * **The old values are deliberately not migrated.** Step zero found a handful of
 * pointer rows (3 in test, 2 in prod, none with an active user depending on
 * them). Rather than build a one-shot backfill with its own IAM role to move
 * five credentials, an operator re-enters each one after this ships — see the
 * checklist in docs/secrets-and-encryption.md. So this migration reports what it
 * abandons instead of refusing to run.
 *
 * Consequences the operator sees until re-entry:
 *
 * - `external_credential` rows survive with a null `password_ciphertext`; label,
 *   username, and portal URL are real data worth keeping. Reveal errors until
 *   someone rotates the password.
 * - `auth_domain` rows survive with a null `oidc_client_secret_ciphertext`.
 *   Federated sign-in keeps working because Cognito already holds the secret;
 *   only an IdP update needs it back.
 * - `org_ehr_connection` rows without a ciphertext are **deleted**, because
 *   `bearer_token_ciphertext` becomes NOT NULL below and the entity declares it
 *   non-null. Nothing references `org_ehr_connection`, so this is a clean
 *   delete; the connection is recreated in the admin UI.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

type CountRow = { n: number | string }
type SlugRow = { slug: string }

async function count(queryRunner: QueryRunner, sql: string): Promise<number> {
  const rows = (await queryRunner.query(sql)) as CountRow[]
  return Number(rows[0]?.n ?? 0)
}

export class DropOrgScopedSecretArns1745645100074 implements MigrationInterface {
  name = 'DropOrgScopedSecretArns1745645100074'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.reportAbandonedValues(queryRunner)
    await this.deleteConnectionsWithoutCiphertext(queryRunner)

    await queryRunner.query(`
      ALTER TABLE \`external_credential\` DROP COLUMN \`password_secret_arn\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\` DROP COLUMN \`bearer_token_secret_arn\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        MODIFY COLUMN \`bearer_token_ciphertext\` text NOT NULL
    `)

    await queryRunner.query(`
      UPDATE \`auth_domain\`
      SET \`provider_config\` = JSON_REMOVE(\`provider_config\`, '$.oidc_client_secret_secret_arn')
      WHERE JSON_EXTRACT(\`provider_config\`, '$.oidc_client_secret_secret_arn') IS NOT NULL
    `)
  }

  /**
   * Names what this release throws away, so the migrate task's log is the record
   * of which credentials need re-entering. Counts and slugs only — a slug is an
   * opaque public handle, and no secret value is read here or anywhere in this
   * migration.
   */
  private async reportAbandonedValues(queryRunner: QueryRunner): Promise<void> {
    const externalCredentials = await count(
      queryRunner,
      `SELECT COUNT(*) AS n FROM \`external_credential\`
       WHERE \`password_secret_arn\` IS NOT NULL AND \`password_ciphertext\` IS NULL`,
    )
    const authDomains = await count(
      queryRunner,
      `SELECT COUNT(*) AS n FROM \`auth_domain\`
       WHERE JSON_EXTRACT(\`provider_config\`, '$.oidc_client_secret_secret_arn') IS NOT NULL
         AND \`oidc_client_secret_ciphertext\` IS NULL`,
    )
    console.log(
      `[${this.name}] abandoning Secrets Manager values: ` +
        `external_credential=${externalCredentials}, auth_domain=${authDomains}. ` +
        `Re-enter each in the admin UI (docs/secrets-and-encryption.md).`,
    )
  }

  /**
   * Runs before the NOT NULL below. A connection with no bearer token cannot
   * harvest and cannot be tested, so keeping the row would only hide a broken
   * integration behind a column constraint.
   */
  private async deleteConnectionsWithoutCiphertext(queryRunner: QueryRunner): Promise<void> {
    const doomed = (await queryRunner.query(
      `SELECT \`slug\` FROM \`org_ehr_connection\`
       WHERE \`bearer_token_ciphertext\` IS NULL OR \`bearer_token_ciphertext\` = ''`,
    )) as SlugRow[]
    if (doomed.length === 0) {
      return
    }
    console.log(
      `[${this.name}] deleting ${doomed.length} org_ehr_connection row(s) with no ciphertext: ` +
        `${doomed.map((r) => r.slug).join(', ')}. Recreate each connection in the admin UI.`,
    )
    await queryRunner.query(
      `DELETE FROM \`org_ehr_connection\`
       WHERE \`bearer_token_ciphertext\` IS NULL OR \`bearer_token_ciphertext\` = ''`,
    )
  }

  /**
   * Restores the columns so a rollback can boot, but not their contents — the
   * ARNs are gone, the rows they described may be gone, and the secrets they
   * pointed at may already be deleted. Re-adding them nullable is the only
   * honest option.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        MODIFY COLUMN \`bearer_token_ciphertext\` text NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        ADD COLUMN \`bearer_token_secret_arn\` varchar(2048) NULL AFTER \`org_id\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`external_credential\`
        ADD COLUMN \`password_secret_arn\` varchar(2048) NULL AFTER \`username\`
    `)
  }
}
