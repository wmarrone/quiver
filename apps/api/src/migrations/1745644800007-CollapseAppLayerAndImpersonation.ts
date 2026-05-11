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
