/**
 * Makes `user.email` nullable and adds `provisioning_status` (backfill active).
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class UserEmailNullableProvisioningStatus1745645100050 implements MigrationInterface {
  name = 'UserEmailNullableProvisioningStatus1745645100050'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`user\`
        MODIFY COLUMN \`email\` varchar(255) NULL,
        ADD COLUMN \`provisioning_status\` tinyint unsigned NOT NULL DEFAULT 3 AFTER \`cognito_sub\`
    `)
    await queryRunner.query(`
      UPDATE \`user\` SET \`provisioning_status\` = 3
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE \`user\`
        SET \`email\` = CONCAT('unknown-', \`slug\`, '@invalid.local')
        WHERE \`email\` IS NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`user\`
        DROP COLUMN \`provisioning_status\`,
        MODIFY COLUMN \`email\` varchar(255) NOT NULL
    `)
  }
}
