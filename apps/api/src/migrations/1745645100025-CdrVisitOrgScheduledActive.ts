import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CdrVisitOrgScheduledActive1745645100025 implements MigrationInterface {
  name = 'CdrVisitOrgScheduledActive1745645100025'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_visit_org_scheduled_active\`
        ON \`cdr_visit\` (\`org_id\`, \`scheduled_at\`, \`deactivated_at\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX \`IX_cdr_visit_org_scheduled_active\` ON \`cdr_visit\``)
  }
}
