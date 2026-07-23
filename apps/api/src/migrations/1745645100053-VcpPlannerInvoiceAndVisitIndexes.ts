import type { MigrationInterface, QueryRunner } from 'typeorm'

export class VcpPlannerInvoiceAndVisitIndexes1745645100053 implements MigrationInterface {
  name = 'VcpPlannerInvoiceAndVisitIndexes1745645100053'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_invoice_org_issued\`
        ON \`cdr_invoice\` (\`org_id\`, \`issued_at\`)
    `)
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_visit_org_started_active\`
        ON \`cdr_visit\` (\`org_id\`, \`started_at\`, \`deactivated_at\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX \`IX_cdr_visit_org_started_active\` ON \`cdr_visit\``)
    await queryRunner.query(`DROP INDEX \`IX_cdr_invoice_org_issued\` ON \`cdr_invoice\``)
  }
}
