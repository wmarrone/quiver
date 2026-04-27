import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Auth domain DNS verification, sync state, and Cognito IdP coordination.
 * @see docs/identity-and-auth-architecture.md §7
 */
export class AuthDomainSync1745644800002 implements MigrationInterface {
  name = 'AuthDomainSync1745644800002'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`auth_domain\` ADD \`verification_token\` varchar(128) NULL`,
    )
    await queryRunner.query(`ALTER TABLE \`auth_domain\` ADD \`verified_at\` datetime(3) NULL`)
    await queryRunner.query(
      `ALTER TABLE \`auth_domain\` ADD \`sync_status\` varchar(32) NOT NULL DEFAULT 'unverified'`,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE \`auth_domain\` DROP COLUMN \`sync_status\``)
    await queryRunner.query(`ALTER TABLE \`auth_domain\` DROP COLUMN \`verified_at\``)
    await queryRunner.query(`ALTER TABLE \`auth_domain\` DROP COLUMN \`verification_token\``)
  }
}
