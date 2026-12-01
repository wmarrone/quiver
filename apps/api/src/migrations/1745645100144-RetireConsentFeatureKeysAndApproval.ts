/**
 * Retire consent/signature feature keys (`intake.consent`, `intake.signature`,
 * `consent.author`, `consent.approve`, `consent.withdraw`) and make
 * `consent_document_version.approval_id` nullable so publishing no longer
 * requires a separate approval step (QVR-276 folded into QVR-52).
 *
 * Keeps the FK to `consent_approval`, historical approval rows, and all
 * append-only triggers untouched. Does not rewrite historical seed migrations.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

const RETIRED_FEATURE_KEYS = [
  'intake.consent',
  'intake.signature',
  'consent.author',
  'consent.approve',
  'consent.withdraw',
] as const

export class RetireConsentFeatureKeysAndApproval1745645100144 implements MigrationInterface {
  name = 'RetireConsentFeatureKeysAndApproval1745645100144'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `consent_document_version` MODIFY COLUMN `approval_id` int NULL',
    )
    for (const featureKey of RETIRED_FEATURE_KEYS) {
      await queryRunner.query('DELETE FROM `org_feature_grant` WHERE `feature_key` = ?', [
        featureKey,
      ])
      await queryRunner.query('DELETE FROM `feature_default` WHERE `feature_key` = ?', [featureKey])
      // Child `user_feature_assignment_practice` rows cascade on delete.
      await queryRunner.query('DELETE FROM `user_feature_assignment` WHERE `feature_key` = ?', [
        featureKey,
      ])
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Catalog no longer lists these keys, and published versions may now carry
    // a NULL `approval_id`. `down()` intentionally leaves the column nullable
    // and does not reintroduce retired feature keys.
  }
}
