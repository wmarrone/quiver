import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Clinical provider flag for practice users (see `packages/types/src/userRoles.ts`).
 */
export class UserIsProvider1745644800003 implements MigrationInterface {
  name = 'UserIsProvider1745644800003'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`user\`
      ADD COLUMN \`is_provider\` tinyint(1) NOT NULL DEFAULT 0
      AFTER \`is_admin\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE \`user\` DROP COLUMN \`is_provider\``)
  }
}
