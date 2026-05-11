import type { MigrationInterface, QueryRunner } from 'typeorm'

export class AuthDomainEmailOtpAndOtpAttempt1745644800008 implements MigrationInterface {
  name = 'AuthDomainEmailOtpAndOtpAttempt1745644800008'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`auth_domain\`
      ADD COLUMN \`email_otp_login_enabled\` tinyint(1) NOT NULL DEFAULT 0 AFTER \`allow_jit_provisioning\`
    `)
    await queryRunner.query(`
      CREATE TABLE \`auth_otp_attempt\` (
        \`id\` char(36) NOT NULL,
        \`email\` varchar(255) NOT NULL,
        \`cognito_session\` text NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        KEY \`IX_auth_otp_attempt_expires\` (\`expires_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`auth_otp_attempt\``)
    await queryRunner.query(`ALTER TABLE \`auth_domain\` DROP COLUMN \`email_otp_login_enabled\``)
  }
}
