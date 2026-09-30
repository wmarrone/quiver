import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: contract
 * @migration-contract: FEAT-50
 *
 * Drops approval-link columns from databases that applied 1745645100106
 * before those columns were removed from that migration. A fresh run of
 * the edited 0106 does not create them, so each drop is conditional.
 * `opened` and `expired` are not request states. A pre-accept row may still
 * say `issued` until 1745645100111 clears it.
 */
export class NoahEsDropApprovalLink1745645100110 implements MigrationInterface {
  name = 'NoahEsDropApprovalLink1745645100110'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE \`noah_es_connection\`
      SET \`operator_status\` = 'not_started'
      WHERE \`operator_status\` IN ('link_issued', 'expired') AND \`tenant_id\` IS NULL
    `)
    await queryRunner.query(`
      UPDATE \`noah_es_connection\`
      SET \`operator_status\` = 'pending_approval'
      WHERE \`operator_status\` IN ('link_issued', 'expired') AND \`tenant_id\` IS NOT NULL
    `)
    if (await columnExists(queryRunner, 'noah_es_authorization_request', 'superseded_at')) {
      await queryRunner.query(`
        UPDATE \`noah_es_authorization_request\`
        SET \`token_state\` = 'superseded',
            \`superseded_at\` = COALESCE(\`superseded_at\`, CURRENT_TIMESTAMP(3))
        WHERE \`token_state\` IN ('opened', 'expired')
      `)
    }
    await dropIndexIfExists(
      queryRunner,
      'noah_es_authorization_request',
      'IX_noah_es_auth_req_token_hash',
    )
    await dropIndexIfExists(
      queryRunner,
      'noah_es_authorization_request',
      'IX_noah_es_auth_req_state_hash',
    )
    for (const column of [
      'token_hash',
      'token_expires_at',
      'continue_nonce_hash',
      'continue_nonce_expires_at',
      'opened_at',
      'oidc_state_hash',
      'oidc_state_expires_at',
      'oidc_nonce_hash',
      'pkce_verifier_ciphertext',
    ]) {
      await dropColumnIfExists(queryRunner, 'noah_es_authorization_request', column)
    }
    if (await columnExists(queryRunner, 'noah_es_authorization_request', 'idempotency_key')) {
      await queryRunner.query(`
        ALTER TABLE \`noah_es_authorization_request\`
          MODIFY COLUMN \`idempotency_key\` varchar(128) NULL
      `)
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await addColumnIfMissing(
      queryRunner,
      'noah_es_authorization_request',
      'token_hash',
      'varbinary(32) NULL',
    )
    await addColumnIfMissing(
      queryRunner,
      'noah_es_authorization_request',
      'token_expires_at',
      'datetime(3) NULL',
    )
    await addColumnIfMissing(
      queryRunner,
      'noah_es_authorization_request',
      'continue_nonce_hash',
      'varbinary(32) NULL',
    )
    await addColumnIfMissing(
      queryRunner,
      'noah_es_authorization_request',
      'continue_nonce_expires_at',
      'datetime(3) NULL',
    )
    await addColumnIfMissing(
      queryRunner,
      'noah_es_authorization_request',
      'opened_at',
      'datetime(3) NULL',
    )
  }
}

async function columnExists(
  queryRunner: QueryRunner,
  table: string,
  column: string,
): Promise<boolean> {
  const rows: unknown[] = await queryRunner.query(
    `SELECT 1 AS ok FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  )
  return rows.length > 0
}

async function dropColumnIfExists(
  queryRunner: QueryRunner,
  table: string,
  column: string,
): Promise<void> {
  if (await columnExists(queryRunner, table, column)) {
    await queryRunner.query(`ALTER TABLE \`${table}\` DROP COLUMN \`${column}\``)
  }
}

async function dropIndexIfExists(
  queryRunner: QueryRunner,
  table: string,
  index: string,
): Promise<void> {
  const rows: unknown[] = await queryRunner.query(
    `SELECT 1 AS ok FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, index],
  )
  if (rows.length > 0) {
    await queryRunner.query(`ALTER TABLE \`${table}\` DROP INDEX \`${index}\``)
  }
}

async function addColumnIfMissing(
  queryRunner: QueryRunner,
  table: string,
  column: string,
  definition: string,
): Promise<void> {
  if (!(await columnExists(queryRunner, table, column))) {
    await queryRunner.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`)
  }
}
