import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Feature flag `guest-workflow-access` — disabled by default for all roles.
 * Enable via org_feature_override for pilot orgs.
 */
export class GuestWorkflowAccessFeature1745645100032 implements MigrationInterface {
  name = 'GuestWorkflowAccessFeature1745645100032'

  public async up(_queryRunner: QueryRunner): Promise<void> {
    // No feature_default rows — flag is off until explicitly overridden.
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    await _queryRunner.query(
      `DELETE FROM \`org_feature_override\` WHERE \`feature_key\` = 'guest-workflow-access'`,
    )
    await _queryRunner.query(
      `DELETE FROM \`feature_default\` WHERE \`feature_key\` = 'guest-workflow-access'`,
    )
  }
}
