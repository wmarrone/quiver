import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Persist visit_anchor_at = COALESCE(scheduled_at, started_at) as a VIRTUAL
 * generated column so active-DB / hearing-test / visit-time range filters can
 * use a single sargable predicate + index instead of an OR across two columns.
 */
export class CdrVisitVisitAnchorAt1745645100055 implements MigrationInterface {
  name = 'CdrVisitVisitAnchorAt1745645100055'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_visit\`
        ADD COLUMN \`visit_anchor_at\` datetime(3)
          GENERATED ALWAYS AS (COALESCE(\`scheduled_at\`, \`started_at\`)) VIRTUAL
          AFTER \`started_at\`
    `)

    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_visit_org_anchor_active\`
        ON \`cdr_visit\` (\`org_id\`, \`visit_anchor_at\`, \`deactivated_at\`)
    `)

    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_visit_org_anchor_loc\`
        ON \`cdr_visit\` (\`org_id\`, \`visit_anchor_at\`, \`deactivated_at\`, \`location_id\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX \`IX_cdr_visit_org_anchor_loc\` ON \`cdr_visit\`
    `)
    await queryRunner.query(`
      DROP INDEX \`IX_cdr_visit_org_anchor_active\` ON \`cdr_visit\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_visit\` DROP COLUMN \`visit_anchor_at\`
    `)
  }
}
