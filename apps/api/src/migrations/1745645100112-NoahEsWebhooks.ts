import { requireNoahEsEhrSystem } from '@quiver/types'
import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: contract
 * @migration-contract: FEAT-50
 *
 * Event receiver tables, the echo-suppression table, subscription columns,
 * the measure session id, and one-current-raw-payload markers.
 * Backfill copies a session id onto the measure once. Later reads use the column.
 */
export class NoahEsWebhooks1745645100112 implements MigrationInterface {
  name = 'NoahEsWebhooks1745645100112'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        ADD COLUMN \`event_notification_secret_ciphertext\` text NULL,
        ADD COLUMN \`event_subscription_id\` varchar(128) NULL,
        ADD COLUMN \`event_subscription_endpoint_url\` varchar(2048) NULL,
        ADD COLUMN \`event_subscription_state\` varchar(32) NULL,
        ADD COLUMN \`subscription_checked_at\` datetime(3) NULL,
        ADD COLUMN \`last_event_received_at\` datetime(3) NULL,
        ADD COLUMN \`subscription_last_error\` varchar(64) NULL,
        ADD COLUMN \`event_subscription_events_hash\` varchar(64) NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_source_capture\`
        ADD COLUMN \`omitted_paths_json\` json NULL,
        ADD COLUMN \`superseded_at\` datetime(3) NULL
    `)
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_source_capture_es_current\`
        ON \`cdr_source_capture\` (
          \`org_id\`,
          \`ehr_system\`,
          \`ehr_record_kind\`,
          \`ehr_record_id\`,
          \`superseded_at\`
        )
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_measure\`
        ADD COLUMN \`ehr_session_id\` varchar(64) NULL
    `)
    await queryRunner.query(`
      UPDATE \`cdr_patient_measure\` m
      INNER JOIN \`cdr_source_capture\` c ON c.id = m.source_capture_id
      SET m.ehr_session_id = LOWER(NULLIF(
        JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$._session.session_id')),
        'null'
      ))
      WHERE m.ehr_session_id IS NULL
        AND JSON_TYPE(JSON_EXTRACT(c.raw_payload, '$._session.session_id')) = 'STRING'
    `)
    await queryRunner.query(`
      UPDATE \`cdr_patient_measure\` m
      INNER JOIN \`cdr_source_capture\` c ON c.id = m.source_capture_id
      SET m.ehr_session_id = LOWER(COALESCE(
        NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.sessionId')), 'null'),
        NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.SessionId')), 'null')
      ))
      WHERE m.ehr_session_id IS NULL
        AND c.ehr_system = ${requireNoahEsEhrSystem().code}
        AND (
          JSON_TYPE(JSON_EXTRACT(c.raw_payload, '$.sessionId')) = 'STRING'
          OR JSON_TYPE(JSON_EXTRACT(c.raw_payload, '$.SessionId')) = 'STRING'
        )
    `)
    await queryRunner.query(`
      CREATE TABLE \`noah_es_event\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`connection_id\` int NOT NULL,
        \`notification_event_id\` varchar(128) NOT NULL,
        \`event_type\` varchar(64) NOT NULL,
        \`status\` varchar(16) NOT NULL,
        \`outcome\` varchar(64) NULL,
        \`attempt\` int UNSIGNED NOT NULL DEFAULT 0,
        \`available_at\` datetime(3) NOT NULL,
        \`heartbeat_at\` datetime(3) NULL,
        \`claimed_at\` datetime(3) NULL,
        \`finished_at\` datetime(3) NULL,
        \`last_error\` varchar(64) NULL,
        \`resource_id\` varchar(128) NULL,
        \`href\` varchar(2048) NULL,
        \`correlation_id\` varchar(128) NULL,
        \`tenant_id\` varchar(128) NULL,
        \`claimed_by\` varchar(128) NULL,
        \`run_id\` varchar(32) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_noah_es_event_delivery\` (\`connection_id\`, \`notification_event_id\`),
        KEY \`IX_noah_es_event_pending\` (\`connection_id\`, \`status\`, \`available_at\`),
        KEY \`IX_noah_es_event_status\` (\`status\`, \`available_at\`),
        CONSTRAINT \`FK_noah_es_event_connection\`
          FOREIGN KEY (\`connection_id\`) REFERENCES \`noah_es_connection\` (\`id\`)
      ) ENGINE=InnoDB
    `)
    await queryRunner.query(`
      CREATE TABLE \`noah_es_write_echo\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`connection_id\` int NOT NULL,
        \`correlation_id\` varchar(128) NULL,
        \`patient_resource_id\` varchar(128) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        KEY \`IX_noah_es_write_echo_due\` (\`connection_id\`, \`expires_at\`),
        KEY \`IX_noah_es_write_echo_correlation\` (\`connection_id\`, \`correlation_id\`),
        CONSTRAINT \`FK_noah_es_write_echo_connection\`
          FOREIGN KEY (\`connection_id\`) REFERENCES \`noah_es_connection\` (\`id\`)
      ) ENGINE=InnoDB
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`noah_es_write_echo\``)
    await queryRunner.query(`DROP TABLE \`noah_es_event\``)
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_measure\` DROP COLUMN \`ehr_session_id\`
    `)
    await queryRunner.query(
      `DROP INDEX \`IX_cdr_source_capture_es_current\` ON \`cdr_source_capture\``,
    )
    await queryRunner.query(`
      ALTER TABLE \`cdr_source_capture\`
        DROP COLUMN \`omitted_paths_json\`,
        DROP COLUMN \`superseded_at\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        DROP COLUMN \`event_notification_secret_ciphertext\`,
        DROP COLUMN \`event_subscription_id\`,
        DROP COLUMN \`event_subscription_endpoint_url\`,
        DROP COLUMN \`event_subscription_state\`,
        DROP COLUMN \`subscription_checked_at\`,
        DROP COLUMN \`last_event_received_at\`,
        DROP COLUMN \`subscription_last_error\`,
        DROP COLUMN \`event_subscription_events_hash\`
    `)
  }
}
