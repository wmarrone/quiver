import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Default feature access for `cdr.clinical-review.read` on practice org roles. */
const CDR_CLINICAL_REVIEW_DEFAULT_SEED = [
  {
    orgType: 2,
    roleKey: 'practice_manager',
    featureKey: 'cdr.clinical-review.read',
    enabled: true,
  },
  {
    orgType: 2,
    roleKey: 'practice_provider',
    featureKey: 'cdr.clinical-review.read',
    enabled: true,
  },
  { orgType: 2, roleKey: 'practice_pcc', featureKey: 'cdr.clinical-review.read', enabled: true },
  {
    orgType: 3,
    roleKey: 'practice_manager',
    featureKey: 'cdr.clinical-review.read',
    enabled: true,
  },
  {
    orgType: 3,
    roleKey: 'practice_provider',
    featureKey: 'cdr.clinical-review.read',
    enabled: true,
  },
  { orgType: 3, roleKey: 'practice_pcc', featureKey: 'cdr.clinical-review.read', enabled: true },
] as const

export class CdrClinicalReviewFeature1745645100005 implements MigrationInterface {
  name = 'CdrClinicalReviewFeature1745645100005'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const row of CDR_CLINICAL_REVIEW_DEFAULT_SEED) {
      await queryRunner.query(
        `INSERT INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey, row.enabled ? 1 : 0],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`feature_default\` WHERE \`feature_key\` = 'cdr.clinical-review.read'`,
    )
  }
}
