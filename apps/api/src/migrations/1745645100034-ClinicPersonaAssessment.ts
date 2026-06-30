import type { MigrationInterface, QueryRunner } from 'typeorm'
import {
  questionnaireSchema,
  CLINIC_PERSONA_QUESTIONNAIRE,
  CLINIC_PERSONA_QUESTIONNAIRE_SLUG,
  CLINIC_PERSONA_QUESTIONNAIRE_TITLE,
} from '@quiver/types'

/**
 * FEAT-39 clinic persona assessment seed (published, non-PHI).
 */
export class ClinicPersonaAssessment1745645100034 implements MigrationInterface {
  name = 'ClinicPersonaAssessment1745645100034'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.seedClinicPersonaQuestionnaire(queryRunner)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`workflow_definition\` WHERE \`slug\` = ? AND \`version\` = 1`,
      [CLINIC_PERSONA_QUESTIONNAIRE_SLUG],
    )
  }

  private async seedClinicPersonaQuestionnaire(queryRunner: QueryRunner): Promise<void> {
    const existing = await queryRunner.query(
      `SELECT \`id\` FROM \`workflow_definition\` WHERE \`slug\` = ? AND \`version\` = 1`,
      [CLINIC_PERSONA_QUESTIONNAIRE_SLUG],
    )
    if (existing.length > 0) return
    const parsed = questionnaireSchema.parse(CLINIC_PERSONA_QUESTIONNAIRE)
    const schemaJson = JSON.stringify(parsed)
    await queryRunner.query(
      `INSERT INTO \`workflow_definition\` (\`slug\`, \`version\`, \`title\`, \`schema\`, \`is_phi\`, \`status\`, \`owner_org_id\`, \`created_at\`, \`updated_at\`)
       VALUES (?, 1, ?, ?, 0, 'published', NULL, NOW(3), NOW(3))`,
      [CLINIC_PERSONA_QUESTIONNAIRE_SLUG, CLINIC_PERSONA_QUESTIONNAIRE_TITLE, schemaJson],
    )
  }
}
