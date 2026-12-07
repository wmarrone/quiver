import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Add `is_assignable` flag to `workflow_definition` (QVR-45 / BH45R-1).
 *
 * Existing definitions default to assignable (`1`). Render-only templates such
 * as `arrow-patient-intake` store `0` and are blocked from staff assignment,
 * guest links, kiosk handoffs, and operator test runners.
 *
 * Note: the separate seed migration for `arrow-patient-intake` v1 stays unbuilt
 * under content gate FLO45P-6 until MQ1 and MQ2 arrive.
 */
export class WorkflowDefinitionAssignable1745645100150 implements MigrationInterface {
  name = 'WorkflowDefinitionAssignable1745645100150'

  public async up(queryRunner: QueryRunner): Promise<void> {
    const existing = (await queryRunner.query(
      `SELECT COUNT(*) AS cnt
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'workflow_definition'
          AND COLUMN_NAME = 'is_assignable'`,
    )) as Array<{ cnt: string | number }>
    if (Number(existing[0]?.cnt ?? 0) === 0) {
      await queryRunner.query(
        'ALTER TABLE `workflow_definition` ADD COLUMN `is_assignable` tinyint(1) NOT NULL DEFAULT 1 AFTER `is_phi`',
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const existing = (await queryRunner.query(
      `SELECT COUNT(*) AS cnt
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'workflow_definition'
          AND COLUMN_NAME = 'is_assignable'`,
    )) as Array<{ cnt: string | number }>
    if (Number(existing[0]?.cnt ?? 0) > 0) {
      await queryRunner.query('ALTER TABLE `workflow_definition` DROP COLUMN `is_assignable`')
    }
  }
}
