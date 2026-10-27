import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Who was being impersonated when a background row was queued.
 * Null when the save was not impersonated. Existing rows stay null.
 */
export class ScheduledWorkActingAs1745645100120 implements MigrationInterface {
  name = 'ScheduledWorkActingAs1745645100120'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`scheduled_work_item\`
        ADD COLUMN \`acting_as_user_id\` int NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`scheduled_work_item\` DROP COLUMN \`acting_as_user_id\`
    `)
  }
}
