import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Civil-date axis for VCP planner visit bucketing.
 *
 * visit_anchor_date cannot be generated: HTTP rows need the location time zone.
 * The in-migration fill is DATE(COALESCE(scheduled_at, started_at)), which is
 * the correct file-feed civil day. HTTP evening rows stay on that UTC day until
 * the next harvest write or `precompute:run --recompute-visit-dates`.
 *
 * Instant indexes on visit_anchor_at stay. ORDER BY still uses that column.
 */
export class VcpCivilDateAxis1745645100098 implements MigrationInterface {
  name = 'VcpCivilDateAxis1745645100098'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_visit\`
        ADD COLUMN \`visit_anchor_date\` date NULL
          AFTER \`visit_anchor_at\`
    `)
    await queryRunner.query(`
      UPDATE \`cdr_visit\`
        SET \`visit_anchor_date\` = DATE(COALESCE(\`scheduled_at\`, \`started_at\`))
        WHERE \`visit_anchor_date\` IS NULL
          AND COALESCE(\`scheduled_at\`, \`started_at\`) IS NOT NULL
    `)
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_visit_org_anchor_date_active\`
        ON \`cdr_visit\` (\`org_id\`, \`visit_anchor_date\`, \`deactivated_at\`)
    `)
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_visit_org_anchor_date_loc\`
        ON \`cdr_visit\` (\`org_id\`, \`visit_anchor_date\`, \`deactivated_at\`, \`location_id\`)
    `)

    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\`
        CHANGE \`test_at\` \`test_date\` date NULL
    `)

    await queryRunner.query(`
      ALTER TABLE \`rpt_org_planner_metric_snapshot\`
        ADD COLUMN \`computation_version\` int NOT NULL DEFAULT 0
          AFTER \`primitives\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_planner_metric_snapshot\`
        DROP COLUMN \`computation_version\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`rpt_org_monthly_cohort_member\`
        CHANGE \`test_date\` \`test_at\` datetime(3) NULL
    `)
    await queryRunner.query(`
      DROP INDEX \`IX_cdr_visit_org_anchor_date_loc\` ON \`cdr_visit\`
    `)
    await queryRunner.query(`
      DROP INDEX \`IX_cdr_visit_org_anchor_date_active\` ON \`cdr_visit\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_visit\` DROP COLUMN \`visit_anchor_date\`
    `)
  }
}
