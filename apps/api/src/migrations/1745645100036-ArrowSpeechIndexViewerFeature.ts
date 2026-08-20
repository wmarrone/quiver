/**
 * @migration-unregistered
 * Never listed in `data-source.ts`. The feature was retired by
 * `1745645100037-RetireArrowSpeechIndexFeature` before this file was wired in;
 * registering it now would re-insert the key on already-migrated databases.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Default feature access for `arrow-speech-index.viewer` (delta from catalog at migration time).
 */
const ARROW_SPEECH_INDEX_VIEWER_DEFAULT_SEED = [
  {
    orgType: 2,
    roleKey: 'practice_manager',
    featureKey: 'arrow-speech-index.viewer',
    enabled: true,
  },
  {
    orgType: 2,
    roleKey: 'practice_provider',
    featureKey: 'arrow-speech-index.viewer',
    enabled: true,
  },
  { orgType: 2, roleKey: 'practice_pcc', featureKey: 'arrow-speech-index.viewer', enabled: true },
  {
    orgType: 3,
    roleKey: 'practice_manager',
    featureKey: 'arrow-speech-index.viewer',
    enabled: true,
  },
  {
    orgType: 3,
    roleKey: 'practice_provider',
    featureKey: 'arrow-speech-index.viewer',
    enabled: true,
  },
  { orgType: 3, roleKey: 'practice_pcc', featureKey: 'arrow-speech-index.viewer', enabled: true },
] as const

export class ArrowSpeechIndexViewerFeature1745645100036 implements MigrationInterface {
  name = 'ArrowSpeechIndexViewerFeature1745645100036'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const row of ARROW_SPEECH_INDEX_VIEWER_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey, row.enabled ? 1 : 0],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`feature_default\` WHERE \`feature_key\` = 'arrow-speech-index.viewer'`,
    )
  }
}
