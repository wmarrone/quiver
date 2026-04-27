import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Indexed effective org + HTTP context on audit rows (expand-only).
 * @see docs/identity-and-auth-architecture.md §2.6, §8
 */
export class AuditLogContextColumns1745644800004 implements MigrationInterface {
  name = 'AuditLogContextColumns1745644800004'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`audit_log\`
        ADD COLUMN \`effective_org_id\` int NULL AFTER \`actor_org_id\`,
        ADD COLUMN \`user_agent\` varchar(512) NULL AFTER \`details\`,
        ADD COLUMN \`request_path\` varchar(2048) NULL AFTER \`user_agent\`,
        ADD COLUMN \`request_method\` varchar(16) NULL AFTER \`request_path\`
    `)
    await queryRunner.query(`
      CREATE INDEX \`IX_audit_effective_org_created\` ON \`audit_log\` (\`effective_org_id\`, \`created_at\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX \`IX_audit_effective_org_created\` ON \`audit_log\``)
    await queryRunner.query(`
      ALTER TABLE \`audit_log\`
        DROP COLUMN \`request_method\`,
        DROP COLUMN \`request_path\`,
        DROP COLUMN \`user_agent\`,
        DROP COLUMN \`effective_org_id\`
    `)
  }
}
