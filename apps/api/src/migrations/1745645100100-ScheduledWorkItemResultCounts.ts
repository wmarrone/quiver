import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Stores numeric handler counts so the operator log can show what a run changed. */
export class ScheduledWorkItemResultCounts1745645100100 implements MigrationInterface {
  name = 'ScheduledWorkItemResultCounts1745645100100'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`scheduled_work_item\`
        ADD COLUMN \`result_counts\` json NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`scheduled_work_item\`
        DROP COLUMN \`result_counts\`
    `)
  }
}
