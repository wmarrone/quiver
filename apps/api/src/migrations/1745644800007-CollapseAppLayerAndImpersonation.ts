/**
 * @migration-contract: collapse_app_layer_and_impersonation
 * @migration-phase: contract
 * @released-with: v2026.05.18.x
 *   Drops `org_app_override` and `app_default` as part of collapsing the
 *   app-layer abstraction into the feature-key model. The app code that
 *   referenced those tables was removed in the same PR that introduced this
 *   migration, so no running API version reads or writes them by the time
 *   `up()` executes. Shipped to test 2026-05-1x and has been stable since;
 *   prod runs the same forward sequence from scratch on first apply, so the
 *   net schema is identical and there's no prior prod app version to hold a
 *   stale reference. Annotation added retroactively when PR CI first started
 *   gating master via the release-prod PR.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CollapseAppLayerAndImpersonation1745644800007 implements MigrationInterface {
  name = 'CollapseAppLayerAndImpersonation1745644800007'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM \`audit_log\` WHERE \`resource_type\` = 'feature_access'`)
    await queryRunner.query(
      `DELETE FROM \`feature_default\` WHERE \`feature_key\` LIKE 'platform-admin.%'`,
    )
    await queryRunner.query(
      `DELETE FROM \`org_feature_override\` WHERE \`feature_key\` LIKE 'platform-admin.%'`,
    )
    await queryRunner.query(`DROP TABLE IF EXISTS \`org_app_override\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`app_default\``)
    await queryRunner.query(`ALTER TABLE \`audit_log\` ADD COLUMN \`acting_as_user_id\` int NULL`)
    await queryRunner.query(`
      ALTER TABLE \`audit_log\`
      ADD CONSTRAINT \`FK_audit_log_acting_as_user\` FOREIGN KEY (\`acting_as_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
    `)
    await queryRunner.query(
      `CREATE INDEX \`IX_audit_acting_as_user_created\` ON \`audit_log\` (\`acting_as_user_id\`, \`created_at\`)`,
    )
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    throw new Error('CollapseAppLayerAndImpersonation1745644800007 is irreversible')
  }
}
