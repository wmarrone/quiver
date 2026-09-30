import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: contract
 * @migration-contract: FEAT-50
 *
 * `issued` was the request row saved before HIMSA accepted the post, so a
 * timed-out submit could reuse its idempotency key. That word is not a
 * request state. Those rows become empty (`NULL`). A fresh 0106 already
 * creates a nullable column; this alters databases that applied an older one.
 */
export class NoahEsClearIssuedRequestState1745645100111 implements MigrationInterface {
  name = 'NoahEsClearIssuedRequestState1745645100111'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE \`noah_es_authorization_request\`
      SET \`token_state\` = NULL
      WHERE \`token_state\` = 'issued'
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_authorization_request\`
        MODIFY COLUMN \`token_state\` varchar(32) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE \`noah_es_authorization_request\`
      SET \`token_state\` = 'pending_himsa'
      WHERE \`token_state\` IS NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_authorization_request\`
        MODIFY COLUMN \`token_state\` varchar(32) NOT NULL
    `)
  }
}
