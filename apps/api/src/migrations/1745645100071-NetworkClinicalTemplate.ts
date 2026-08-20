/**
 * Type template only: ownership Networks get clinical viewer + CDR.
 * Does not write org_feature_grant — existing orgs change only via apply-template.
 * `bullseye.simulator` stays platform.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

const ROWS = [
  { orgType: 1, roleKey: 'org_admin', featureKey: 'cdr.clinical-review.read' },
  { orgType: 1, roleKey: 'org_user', featureKey: 'cdr.clinical-review.read' },
  { orgType: 1, roleKey: 'org_admin', featureKey: 'bullseye.viewer' },
  { orgType: 1, roleKey: 'org_user', featureKey: 'bullseye.viewer' },
] as const

export class NetworkClinicalTemplate1745645100071 implements MigrationInterface {
  name = 'NetworkClinicalTemplate1745645100071'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const row of ROWS) {
      await queryRunner.query(
        `INSERT IGNORE INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, 1, NOW(3), NOW(3))`,
        [row.orgType, row.roleKey, row.featureKey],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`feature_default\`
       WHERE \`org_type\` = 1
         AND \`feature_key\` IN ('cdr.clinical-review.read', 'bullseye.viewer')
         AND \`role_key\` IN ('org_admin', 'org_user')`,
    )
  }
}
