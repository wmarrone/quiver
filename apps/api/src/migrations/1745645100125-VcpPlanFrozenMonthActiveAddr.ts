import type { MigrationInterface, QueryRunner } from 'typeorm'

export class VcpPlanFrozenMonthActiveAddr1745645100125 implements MigrationInterface {
  name = 'VcpPlanFrozenMonthActiveAddr1745645100125'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan_frozen_month\`
        DROP INDEX \`UQ_vcp_plan_frozen_month_addr\`,
        ADD COLUMN \`active_addr\` varchar(96)
          GENERATED ALWAYS AS (
            CASE
              WHEN \`deactivated_at\` IS NULL
                THEN CONCAT_WS(':', \`plan_id\`, \`revision_number\`, \`unit_id\`, \`year\`, \`month\`)
              ELSE NULL
            END
          ) STORED,
        ADD UNIQUE KEY \`UQ_vcp_plan_frozen_month_active\` (\`active_addr\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan_frozen_month\`
        DROP INDEX \`UQ_vcp_plan_frozen_month_active\`,
        DROP COLUMN \`active_addr\`,
        ADD UNIQUE KEY \`UQ_vcp_plan_frozen_month_addr\`
          (\`plan_id\`, \`revision_number\`, \`unit_id\`, \`year\`, \`month\`)
    `)
  }
}
