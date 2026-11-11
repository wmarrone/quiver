import type { MigrationInterface, QueryRunner } from 'typeorm'

export class VcpPlanFrozenMonthActiveAddr1745645100125 implements MigrationInterface {
  name = 'VcpPlanFrozenMonthActiveAddr1745645100125'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // MySQL rejects adding this generated column while the foreign keys exist
    // (errno 1215). The key omits plan_id: a unit id already belongs to one plan,
    // and InnoDB will not restore ON DELETE CASCADE onto a column the expression uses.
    // Drop the foreign keys, replace the unique key, then put them back.
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan_frozen_month\`
        DROP FOREIGN KEY \`FK_vcp_plan_frozen_month_plan\`,
        DROP FOREIGN KEY \`FK_vcp_plan_frozen_month_unit\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan_frozen_month\`
        DROP INDEX \`UQ_vcp_plan_frozen_month_addr\`,
        ADD COLUMN \`active_addr\` varchar(96)
          GENERATED ALWAYS AS (
            CASE
              WHEN \`deactivated_at\` IS NULL
                THEN CONCAT_WS(':', \`revision_number\`, \`unit_id\`, \`year\`, \`month\`)
              ELSE NULL
            END
          ) STORED,
        ADD UNIQUE KEY \`UQ_vcp_plan_frozen_month_active\` (\`active_addr\`)
    `)
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan_frozen_month\`
        ADD CONSTRAINT \`FK_vcp_plan_frozen_month_plan\`
          FOREIGN KEY (\`plan_id\`) REFERENCES \`vcp_plan\` (\`id\`) ON DELETE CASCADE,
        ADD CONSTRAINT \`FK_vcp_plan_frozen_month_unit\`
          FOREIGN KEY (\`unit_id\`) REFERENCES \`vcp_plan_unit\` (\`id\`) ON DELETE RESTRICT
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Do not roll this back once any plan has been re-frozen. The old unique
    // key includes deactivated rows, so a live month and its deactivated copy
    // collide and the restore fails.
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan_frozen_month\`
        DROP FOREIGN KEY \`FK_vcp_plan_frozen_month_plan\`,
        DROP FOREIGN KEY \`FK_vcp_plan_frozen_month_unit\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan_frozen_month\`
        DROP INDEX \`UQ_vcp_plan_frozen_month_active\`,
        DROP COLUMN \`active_addr\`,
        ADD UNIQUE KEY \`UQ_vcp_plan_frozen_month_addr\`
          (\`plan_id\`, \`revision_number\`, \`unit_id\`, \`year\`, \`month\`)
    `)
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan_frozen_month\`
        ADD CONSTRAINT \`FK_vcp_plan_frozen_month_plan\`
          FOREIGN KEY (\`plan_id\`) REFERENCES \`vcp_plan\` (\`id\`) ON DELETE CASCADE,
        ADD CONSTRAINT \`FK_vcp_plan_frozen_month_unit\`
          FOREIGN KEY (\`unit_id\`) REFERENCES \`vcp_plan_unit\` (\`id\`) ON DELETE RESTRICT
    `)
  }
}
