/**
 * @migration-phase: contract
 * @migration-contract: FEAT-53
 *
 * Replaces the one-time magic CSV link with a marketing guest invite. Existing
 * grants are revoked first, then `token_hash` and `redeemed_at` are dropped.
 * Those tokens cannot be replayed. Rows are not deleted.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class MarketingGuestOtpGrant1745645100105 implements MigrationInterface {
  name = 'MarketingGuestOtpGrant1745645100105'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE \`marketing_support_list_download_grant\`
      SET \`revoked_at\` = UTC_TIMESTAMP(3)
      WHERE \`revoked_at\` IS NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`marketing_support_list_download_grant\`
        ADD COLUMN \`recipient_email\` varchar(255) NULL AFTER \`list_id\`,
        ADD COLUMN \`verified_at\` datetime(3) NULL AFTER \`expires_at\`,
        ADD COLUMN \`downloaded_at\` datetime(3) NULL AFTER \`verified_at\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`marketing_support_list_download_grant\`
        DROP INDEX \`IX_msldg_token_hash\`,
        DROP COLUMN \`token_hash\`,
        DROP COLUMN \`redeemed_at\`
    `)
    await queryRunner.query(`
      CREATE TABLE \`marketing_guest_otp_attempt\` (
        \`id\` char(36) NOT NULL,
        \`grant_id\` int NOT NULL,
        \`secret_hash\` char(64) NOT NULL,
        \`attempt_count\` int NOT NULL DEFAULT 0,
        \`expires_at\` datetime(3) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        KEY \`IX_mgoa_grant\` (\`grant_id\`),
        KEY \`IX_mgoa_expires\` (\`expires_at\`),
        CONSTRAINT \`FK_mgoa_grant\` FOREIGN KEY (\`grant_id\`) REFERENCES \`marketing_support_list_download_grant\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`marketing_guest_otp_attempt\``)
    await queryRunner.query(`
      ALTER TABLE \`marketing_support_list_download_grant\`
        ADD COLUMN \`token_hash\` char(64) NULL,
        ADD COLUMN \`redeemed_at\` datetime(3) NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`marketing_support_list_download_grant\`
        DROP COLUMN \`downloaded_at\`,
        DROP COLUMN \`verified_at\`,
        DROP COLUMN \`recipient_email\`
    `)
  }
}
