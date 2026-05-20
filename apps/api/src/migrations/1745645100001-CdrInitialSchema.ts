import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Clinical Data Repository (CDR): ingestion run, source capture, and core clinical entities.
 * All tables prefixed `cdr_`. Expand-only additive DDL.
 */
export class CdrInitialSchema1745645100001 implements MigrationInterface {
  name = 'CdrInitialSchema1745645100001'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_ingestion_run\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`import_mechanism\` tinyint unsigned NOT NULL,
        \`source_ref\` varchar(1024) NOT NULL DEFAULT '',
        \`actor_user_id\` int NULL,
        \`started_at\` datetime(3) NOT NULL,
        \`finished_at\` datetime(3) NULL,
        \`status\` varchar(16) NOT NULL DEFAULT 'running',
        \`records_seen\` int NOT NULL DEFAULT 0,
        \`records_written\` int NOT NULL DEFAULT 0,
        \`records_skipped\` int NOT NULL DEFAULT 0,
        \`errors_summary\` json NULL,
        \`archived_at\` datetime(3) NULL,
        \`archive_uri\` varchar(1024) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_ingestion_run_slug\` (\`slug\`),
        KEY \`IX_cdr_ingestion_run_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_ingestion_run_org_finished\` (\`org_id\`, \`finished_at\`),
        CONSTRAINT \`FK_cdr_ingestion_run_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_ingestion_run_actor_user\` FOREIGN KEY (\`actor_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_source_capture\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`first_run_id\` bigint NOT NULL,
        \`last_run_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_record_kind\` varchar(40) NOT NULL,
        \`ehr_record_id\` varchar(128) NULL,
        \`payload_hash\` char(64) NOT NULL,
        \`hash_version\` smallint unsigned NOT NULL DEFAULT 1,
        \`raw_payload\` json NULL,
        \`first_seen_at\` datetime(3) NOT NULL,
        \`last_seen_at\` datetime(3) NOT NULL,
        \`seen_count\` int unsigned NOT NULL DEFAULT 1,
        \`archived_at\` datetime(3) NULL,
        \`archive_uri\` varchar(1024) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_source_capture_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_source_capture_dedup\` (
          \`org_id\`,
          \`ehr_system\`,
          \`ehr_record_kind\`,
          \`ehr_record_id\`,
          \`hash_version\`,
          \`payload_hash\`
        ),
        KEY \`IX_cdr_source_capture_org_first_run\` (\`org_id\`, \`first_run_id\`),
        KEY \`IX_cdr_source_capture_org_last_run\` (\`org_id\`, \`last_run_id\`),
        KEY \`IX_cdr_source_capture_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_source_capture_history\` (
          \`org_id\`,
          \`ehr_system\`,
          \`ehr_record_kind\`,
          \`ehr_record_id\`,
          \`first_seen_at\`
        ),
        CONSTRAINT \`FK_cdr_source_capture_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_source_capture_first_run\` FOREIGN KEY (\`first_run_id\`) REFERENCES \`cdr_ingestion_run\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_source_capture_last_run\` FOREIGN KEY (\`last_run_id\`) REFERENCES \`cdr_ingestion_run\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_patient\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(255) NULL,
        \`given_name\` varchar(100) NULL,
        \`family_name\` varchar(100) NULL,
        \`middle_name\` varchar(100) NULL,
        \`preferred_name\` varchar(100) NULL,
        \`display_full_name\` varchar(255) NULL,
        \`date_of_birth\` date NULL,
        \`sex\` varchar(20) NULL,
        \`gender\` varchar(64) NULL,
        \`email\` varchar(255) NULL,
        \`phone\` varchar(20) NULL,
        \`address_line1\` varchar(255) NULL,
        \`address_line2\` varchar(255) NULL,
        \`city\` varchar(100) NULL,
        \`state\` varchar(32) NULL,
        \`country\` varchar(128) NULL,
        \`postal_code\` varchar(32) NULL,
        \`preferred_clinic_ehr_id\` varchar(255) NULL,
        \`preferred_provider_ehr_id\` varchar(255) NULL,
        \`preferred_communication_method\` tinyint unsigned NULL,
        \`do_not_email\` tinyint(1) NOT NULL DEFAULT 0,
        \`do_not_message\` tinyint(1) NOT NULL DEFAULT 0,
        \`photo_url\` varchar(1024) NULL,
        \`referral_source_ehr_id\` varchar(255) NULL,
        \`referral_source_name\` varchar(255) NULL,
        \`sub_referral_source_ehr_id\` varchar(255) NULL,
        \`sub_referral_source_name\` varchar(255) NULL,
        \`primary_care_physician_name\` varchar(255) NULL,
        \`referring_physician_name\` varchar(255) NULL,
        \`crm_segment\` tinyint unsigned NULL,
        \`unread_inbound_message_count\` int unsigned NULL,
        \`ehr_updated_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_patient_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_patient_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_patient_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_patient_org_created\` (\`org_id\`, \`created_at\`),
        CONSTRAINT \`FK_cdr_patient_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_patient_policy\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`patient_id\` int NOT NULL,
        \`source_capture_id\` bigint NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(255) NULL,
        \`carrier_name\` varchar(255) NULL,
        \`plan_name\` varchar(255) NULL,
        \`plan_notes\` text NULL,
        \`member_id\` varchar(128) NULL,
        \`group_number\` varchar(128) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_patient_policy_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_patient_policy_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_patient_policy_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_patient_policy_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_patient_policy_patient\` (\`org_id\`, \`patient_id\`),
        CONSTRAINT \`FK_cdr_patient_policy_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_policy_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_policy_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_patient_device\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`patient_id\` int NOT NULL,
        \`source_capture_id\` bigint NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(255) NULL,
        \`serial_number\` varchar(128) NULL,
        \`model\` varchar(255) NULL,
        \`ear\` tinyint unsigned NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_patient_device_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_patient_device_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_patient_device_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_patient_device_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_patient_device_patient\` (\`org_id\`, \`patient_id\`),
        CONSTRAINT \`FK_cdr_patient_device_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_device_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_device_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_visit\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`patient_id\` int NOT NULL,
        \`location_id\` int NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(255) NULL,
        \`scheduled_at\` datetime(3) NULL,
        \`started_at\` datetime(3) NULL,
        \`ended_at\` datetime(3) NULL,
        \`status\` varchar(20) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_visit_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_visit_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_visit_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_visit_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_visit_patient\` (\`org_id\`, \`patient_id\`),
        CONSTRAINT \`FK_cdr_visit_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_visit_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_visit_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_visit_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_invoice\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`patient_id\` int NOT NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(255) NULL,
        \`issued_at\` datetime(3) NULL,
        \`total_amount_cents\` bigint NULL,
        \`currency\` char(3) NOT NULL DEFAULT 'USD',
        \`status\` varchar(20) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_invoice_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_invoice_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_invoice_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_invoice_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_invoice_patient\` (\`org_id\`, \`patient_id\`),
        CONSTRAINT \`FK_cdr_invoice_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_invoice_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_invoice_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_line_item\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`invoice_id\` bigint NOT NULL,
        \`source_capture_id\` bigint NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(255) NULL,
        \`description\` varchar(255) NULL,
        \`quantity\` decimal(12,3) NULL,
        \`unit_amount_cents\` bigint NULL,
        \`total_amount_cents\` bigint NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_line_item_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_line_item_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_line_item_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_line_item_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_line_item_invoice\` (\`org_id\`, \`invoice_id\`),
        CONSTRAINT \`FK_cdr_line_item_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_line_item_invoice\` FOREIGN KEY (\`invoice_id\`) REFERENCES \`cdr_invoice\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_line_item_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_patient_measure\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`patient_id\` int NOT NULL,
        \`visit_id\` bigint NULL,
        \`source_capture_id\` bigint NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(255) NULL,
        \`class_code\` char(4) NOT NULL,
        \`type_code\` char(4) NOT NULL,
        \`data\` json NOT NULL,
        \`data_schema_version\` smallint unsigned NOT NULL DEFAULT 1,
        \`observed_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_patient_measure_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_patient_measure_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_patient_measure_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_patient_measure_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_patient_measure_patient\` (\`org_id\`, \`patient_id\`),
        KEY \`IX_cdr_patient_measure_class_type_obs\` (
          \`org_id\`,
          \`patient_id\`,
          \`class_code\`,
          \`type_code\`,
          \`observed_at\`
        ),
        CONSTRAINT \`FK_cdr_patient_measure_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_measure_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_measure_visit\` FOREIGN KEY (\`visit_id\`) REFERENCES \`cdr_visit\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_measure_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_patient_measure\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_line_item\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_invoice\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_visit\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_patient_device\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_patient_policy\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_patient\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_source_capture\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_ingestion_run\``)
  }
}
