import type { MigrationInterface, QueryRunner } from 'typeorm'
import {
  questionnaireSchema,
  TEST_ALL_TYPES_QUESTIONNAIRE,
  TEST_ALL_TYPES_QUESTIONNAIRE_SLUG,
  TEST_ALL_TYPES_QUESTIONNAIRE_TITLE,
} from '@quiver/types'

/**
 * FEAT-26 questionnaire core: response scores, test segregation, delivery_app, all-types test questionnaire seed.
 */
export class QuestionnaireCoreAndTestQuestionnaire1745645100033 implements MigrationInterface {
  name = 'QuestionnaireCoreAndTestQuestionnaire1745645100033'

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await this.columnExists(queryRunner, 'workflow_response', 'scores'))) {
      await queryRunner.query(
        `ALTER TABLE \`workflow_response\` ADD COLUMN \`scores\` json NULL AFTER \`answers\``,
      )
    }
    if (!(await this.columnExists(queryRunner, 'workflow_response', 'scoring_provenance'))) {
      await queryRunner.query(
        `ALTER TABLE \`workflow_response\` ADD COLUMN \`scoring_provenance\` json NULL AFTER \`scores\``,
      )
    }
    if (!(await this.columnExists(queryRunner, 'workflow_response', 'is_test'))) {
      await queryRunner.query(
        `ALTER TABLE \`workflow_response\` ADD COLUMN \`is_test\` tinyint(1) NOT NULL DEFAULT 0 AFTER \`submitted_at\``,
      )
    }
    if (!(await this.columnExists(queryRunner, 'workflow_assignment', 'is_test'))) {
      await queryRunner.query(
        `ALTER TABLE \`workflow_assignment\` ADD COLUMN \`is_test\` tinyint(1) NOT NULL DEFAULT 0 AFTER \`completed_at\``,
      )
    }
    if (!(await this.columnExists(queryRunner, 'workflow_assignment', 'delivery_app'))) {
      await queryRunner.query(
        `ALTER TABLE \`workflow_assignment\` ADD COLUMN \`delivery_app\` varchar(16) NOT NULL DEFAULT 'apex' AFTER \`delivery_method\``,
      )
      await queryRunner.query(
        `UPDATE \`workflow_assignment\` SET \`delivery_app\` = 'care' WHERE \`subject_patient_id\` IS NOT NULL`,
      )
    }

    await this.seedTestAllTypesQuestionnaire(queryRunner)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`workflow_definition\` WHERE \`slug\` = ? AND \`version\` = 1`,
      [TEST_ALL_TYPES_QUESTIONNAIRE_SLUG],
    )
    if (await this.columnExists(queryRunner, 'workflow_assignment', 'delivery_app')) {
      await queryRunner.query(`ALTER TABLE \`workflow_assignment\` DROP COLUMN \`delivery_app\``)
    }
    if (await this.columnExists(queryRunner, 'workflow_assignment', 'is_test')) {
      await queryRunner.query(`ALTER TABLE \`workflow_assignment\` DROP COLUMN \`is_test\``)
    }
    if (await this.columnExists(queryRunner, 'workflow_response', 'is_test')) {
      await queryRunner.query(`ALTER TABLE \`workflow_response\` DROP COLUMN \`is_test\``)
    }
    if (await this.columnExists(queryRunner, 'workflow_response', 'scoring_provenance')) {
      await queryRunner.query(
        `ALTER TABLE \`workflow_response\` DROP COLUMN \`scoring_provenance\``,
      )
    }
    if (await this.columnExists(queryRunner, 'workflow_response', 'scores')) {
      await queryRunner.query(`ALTER TABLE \`workflow_response\` DROP COLUMN \`scores\``)
    }
  }

  private async seedTestAllTypesQuestionnaire(queryRunner: QueryRunner): Promise<void> {
    const existing = await queryRunner.query(
      `SELECT \`id\` FROM \`workflow_definition\` WHERE \`slug\` = ? AND \`version\` = 1`,
      [TEST_ALL_TYPES_QUESTIONNAIRE_SLUG],
    )
    if (existing.length > 0) return
    const parsed = questionnaireSchema.parse(TEST_ALL_TYPES_QUESTIONNAIRE)
    const schemaJson = JSON.stringify(parsed)
    await queryRunner.query(
      `INSERT INTO \`workflow_definition\` (\`slug\`, \`version\`, \`title\`, \`schema\`, \`is_phi\`, \`status\`, \`owner_org_id\`, \`created_at\`, \`updated_at\`)
       VALUES (?, 1, ?, ?, 0, 'published', NULL, NOW(3), NOW(3))`,
      [TEST_ALL_TYPES_QUESTIONNAIRE_SLUG, TEST_ALL_TYPES_QUESTIONNAIRE_TITLE, schemaJson],
    )
  }

  private async columnExists(
    queryRunner: QueryRunner,
    table: string,
    column: string,
  ): Promise<boolean> {
    const rows = await queryRunner.query(
      `SELECT 1 FROM \`INFORMATION_SCHEMA\`.\`COLUMNS\`
         WHERE \`TABLE_SCHEMA\` = DATABASE() AND \`TABLE_NAME\` = ? AND \`COLUMN_NAME\` = ?`,
      [table, column],
    )
    return rows.length > 0
  }
}
