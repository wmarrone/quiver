import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Background work queue. open_slot is the kind only while pending so a second
 * enqueue can sit behind a running row. Unique (org_id, open_slot); MySQL
 * allows many nulls.
 */
export class ScheduledWorkItem1745645100099 implements MigrationInterface {
  name = 'ScheduledWorkItem1745645100099'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`scheduled_work_item\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`kind\` varchar(64) NOT NULL,
        \`payload_json\` json NOT NULL,
        \`status\` varchar(16) NOT NULL,
        \`available_at\` datetime(3) NOT NULL,
        \`claimed_at\` datetime(3) NULL,
        \`heartbeat_at\` datetime(3) NULL,
        \`finished_at\` datetime(3) NULL,
        \`holder\` varchar(128) NULL,
        \`attempt\` int NOT NULL DEFAULT 0,
        \`last_error\` varchar(200) NULL,
        \`requested_by_user_id\` int NULL,
        \`outcome\` varchar(64) NULL,
        \`open_slot\` varchar(64) GENERATED ALWAYS AS (
          CASE WHEN \`status\` = 'pending' THEN \`kind\` ELSE NULL END
        ) STORED,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_scheduled_work_item_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_scheduled_work_item_org_open_slot\` (\`org_id\`, \`open_slot\`),
        KEY \`IX_scheduled_work_item_status_available\` (\`status\`, \`available_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `scheduled_work_item`')
  }
}
