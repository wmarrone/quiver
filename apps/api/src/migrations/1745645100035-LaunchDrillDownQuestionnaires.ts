import type { MigrationInterface, QueryRunner } from 'typeorm'
import {
  questionnaireSchema,
  THI_QUESTIONNAIRE,
  THI_QUESTIONNAIRE_SLUG,
  THI_QUESTIONNAIRE_TITLE,
  DHI_QUESTIONNAIRE,
  DHI_QUESTIONNAIRE_SLUG,
  DHI_QUESTIONNAIRE_TITLE,
  MINI_COG_QUESTIONNAIRE,
  MINI_COG_QUESTIONNAIRE_SLUG,
  MINI_COG_QUESTIONNAIRE_TITLE,
} from '@quiver/types'

/**
 * FEAT-26 launch drill-down questionnaires: THI, DHI, Mini-Cog.
 * Seeded as draft + PHI until compliance clears licensing for catalog publish.
 */
export class LaunchDrillDownQuestionnaires1745645100035 implements MigrationInterface {
  name = 'LaunchDrillDownQuestionnaires1745645100035'

  private readonly seeds = [
    {
      slug: THI_QUESTIONNAIRE_SLUG,
      title: THI_QUESTIONNAIRE_TITLE,
      schema: THI_QUESTIONNAIRE,
    },
    {
      slug: DHI_QUESTIONNAIRE_SLUG,
      title: DHI_QUESTIONNAIRE_TITLE,
      schema: DHI_QUESTIONNAIRE,
    },
    {
      slug: MINI_COG_QUESTIONNAIRE_SLUG,
      title: MINI_COG_QUESTIONNAIRE_TITLE,
      schema: MINI_COG_QUESTIONNAIRE,
    },
  ] as const

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const seed of this.seeds) {
      await this.seedQuestionnaire(queryRunner, seed.slug, seed.title, seed.schema)
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const seed of this.seeds) {
      await queryRunner.query(
        `DELETE FROM \`workflow_definition\` WHERE \`slug\` = ? AND \`version\` = 1`,
        [seed.slug],
      )
    }
  }

  private async seedQuestionnaire(
    queryRunner: QueryRunner,
    slug: string,
    title: string,
    schema: (typeof this.seeds)[number]['schema'],
  ): Promise<void> {
    const existing = await queryRunner.query(
      `SELECT \`id\` FROM \`workflow_definition\` WHERE \`slug\` = ? AND \`version\` = 1`,
      [slug],
    )
    if (existing.length > 0) return
    const parsed = questionnaireSchema.parse(schema)
    const schemaJson = JSON.stringify(parsed)
    await queryRunner.query(
      `INSERT INTO \`workflow_definition\` (\`slug\`, \`version\`, \`title\`, \`schema\`, \`is_phi\`, \`status\`, \`owner_org_id\`, \`created_at\`, \`updated_at\`)
       VALUES (?, 1, ?, ?, 1, 'draft', NULL, NOW(3), NOW(3))`,
      [slug, title, schemaJson],
    )
  }
}
