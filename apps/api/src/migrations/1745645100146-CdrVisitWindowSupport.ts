import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Expand-only schema for QVR-247 (Arrow Care visit-day refresh):
 * 1. `cdr_visit_window_tick_lease` singleton row (id = 1) for single-flight 5-min ticks.
 * 2. Nullable scheduled-priority gate columns on `cdr_ingest_acquire_latch`.
 * 3. Additive `(org_id, started_at)` index on `cdr_ingestion_run` for scheduled-active
 *    and 06:00 CT catch-up dedup lookups.
 */
export class CdrVisitWindowSupport1745645100146 implements MigrationInterface {
  name = 'CdrVisitWindowSupport1745645100146'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_visit_window_tick_lease\` (
        \`id\` tinyint NOT NULL,
        \`holder\` varchar(128) NOT NULL,
        \`acquired_at\` datetime(3) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      INSERT INTO \`cdr_visit_window_tick_lease\` (\`id\`, \`holder\`, \`acquired_at\`, \`expires_at\`)
      VALUES (1, '', '1970-01-01 00:00:00.000', '1970-01-01 00:00:00.000')
    `)

    await queryRunner.query(`
      ALTER TABLE \`cdr_ingest_acquire_latch\`
        ADD COLUMN \`scheduled_priority_holder\` varchar(128) NULL,
        ADD COLUMN \`scheduled_priority_expires_at\` datetime(3) NULL
    `)

    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_ingestion_run_org_started\`
        ON \`cdr_ingestion_run\` (\`org_id\`, \`started_at\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX \`IX_cdr_ingestion_run_org_started\` ON \`cdr_ingestion_run\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`cdr_ingest_acquire_latch\`
        DROP COLUMN \`scheduled_priority_expires_at\`,
        DROP COLUMN \`scheduled_priority_holder\`
    `)

    await queryRunner.query(`DROP TABLE \`cdr_visit_window_tick_lease\``)
  }
}
