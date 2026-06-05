import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CdrManagedCarePlanIndexes1745645100024 implements MigrationInterface {
  name = 'CdrManagedCarePlanIndexes1745645100024'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_invoice_org_managed_care_plan\`
        ON \`cdr_invoice\` (\`org_id\`, \`managed_care_plan\`)
    `)
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_payment_org_invoice_managed_care\`
        ON \`cdr_payment\` (\`org_id\`, \`invoice_id\`, \`managed_care_plan\`)
    `)
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_line_item_org_type_code\`
        ON \`cdr_line_item\` (\`org_id\`, \`type_code\`, \`deactivated_at\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX \`IX_cdr_line_item_org_type_code\` ON \`cdr_line_item\``)
    await queryRunner.query(
      `DROP INDEX \`IX_cdr_payment_org_invoice_managed_care\` ON \`cdr_payment\``,
    )
    await queryRunner.query(
      `DROP INDEX \`IX_cdr_invoice_org_managed_care_plan\` ON \`cdr_invoice\``,
    )
  }
}
