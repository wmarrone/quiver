import type { MigrationInterface, QueryRunner } from 'typeorm'

const RETIRED_FEATURE_KEY = 'arrow-speech-index.viewer'

const DEFAULT_ROWS = [
  [2, 'practice_manager'],
  [2, 'practice_provider'],
  [2, 'practice_pcc'],
  [3, 'practice_manager'],
  [3, 'practice_provider'],
  [3, 'practice_pcc'],
] as const

export class RetireArrowSpeechIndexFeature1745645100037 implements MigrationInterface {
  name = 'RetireArrowSpeechIndexFeature1745645100037'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM \`org_feature_override\` WHERE \`feature_key\` = ?`, [
      RETIRED_FEATURE_KEY,
    ])
    await queryRunner.query(`DELETE FROM \`feature_default\` WHERE \`feature_key\` = ?`, [
      RETIRED_FEATURE_KEY,
    ])
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [orgType, roleKey] of DEFAULT_ROWS) {
      await queryRunner.query(
        `INSERT INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, 1, NOW(3), NOW(3))
         ON DUPLICATE KEY UPDATE \`enabled\` = VALUES(\`enabled\`), \`updated_at\` = NOW(3)`,
        [orgType, roleKey, RETIRED_FEATURE_KEY],
      )
    }
  }
}
