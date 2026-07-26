import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Nightly VCP planner metric primitives at org + location + horizon.
 * Stores an additive primitives slice as JSON; the read path rolls practice
 * slices up across the org rollup or serves a single location slice.
 */
export class RptOrgPlannerMetricSnapshot1745645100056 implements MigrationInterface {
  name = 'RptOrgPlannerMetricSnapshot1745645100056'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`rpt_org_planner_metric_snapshot\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`location_id\` int NOT NULL,
        \`horizon\` varchar(8) NOT NULL,
        \`primitives\` json NOT NULL,
        \`computed_at\` datetime(3) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_rpt_org_planner_metric_snapshot\` (\`org_id\`, \`location_id\`, \`horizon\`),
        KEY \`IX_rpt_org_planner_metric_snapshot_org_horizon\` (\`org_id\`, \`horizon\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`rpt_org_planner_metric_snapshot\``)
  }
}
