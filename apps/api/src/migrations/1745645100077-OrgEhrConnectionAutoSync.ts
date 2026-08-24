import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Per-org scheduled incremental harvest config + leased global job lock.
 */
export class OrgEhrConnectionAutoSync1745645100077 implements MigrationInterface {
  name = 'OrgEhrConnectionAutoSync1745645100077'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
      ADD COLUMN \`auto_sync_enabled\` tinyint(1) NOT NULL DEFAULT 0,
      ADD COLUMN \`auto_sync_interval_minutes\` int NULL,
      ADD COLUMN \`last_scheduled_success_at\` datetime(3) NULL,
      ADD COLUMN \`last_scheduled_finished_at\` datetime(3) NULL,
      ADD COLUMN \`scheduled_failure_streak\` int NOT NULL DEFAULT 0,
      ADD COLUMN \`auto_sync_paused_at\` datetime(3) NULL,
      ADD COLUMN \`auto_sync_pause_reason\` varchar(64) NULL
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_scheduled_harvest_lock\` (
        \`id\` tinyint NOT NULL,
        \`holder\` varchar(128) NOT NULL,
        \`acquired_at\` datetime(3) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_scheduled_harvest_lock\``)
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
      DROP COLUMN \`auto_sync_pause_reason\`,
      DROP COLUMN \`auto_sync_paused_at\`,
      DROP COLUMN \`scheduled_failure_streak\`,
      DROP COLUMN \`last_scheduled_finished_at\`,
      DROP COLUMN \`last_scheduled_success_at\`,
      DROP COLUMN \`auto_sync_interval_minutes\`,
      DROP COLUMN \`auto_sync_enabled\`
    `)
  }
}
