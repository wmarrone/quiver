import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * CDR patient foundation (phase 1): provenance + patient + policy.
 * Visit, billing, device, and measure tables ship in phase 2 — see
 * `migrations/deferred/1745645100004-CdrClinicalEntitiesPhase2.ts`.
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
        \`title\` tinyint unsigned NULL,
        \`date_of_birth\` date NULL,
        \`sex\` varchar(20) NULL,
        \`gender\` varchar(64) NULL,
        \`marital_status\` tinyint unsigned NULL,
        \`email\` varchar(255) NULL,
        \`phone\` varchar(20) NULL,
        \`phone_type\` tinyint unsigned NULL,
        \`secondary_phone\` varchar(20) NULL,
        \`secondary_phone_type\` tinyint unsigned NULL,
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
        \`effective_date\` date NULL,
        \`expiration_date\` date NULL,
        \`payer_id\` varchar(32) NULL,
        \`hearing_benefit_amount_cents\` bigint NULL,
        \`deductible_amount_cents\` bigint NULL,
        \`copay_amount_cents\` bigint NULL,
        \`has_hearing_aid_benefit\` tinyint(1) NOT NULL DEFAULT 0,
        \`policy_type\` tinyint unsigned NULL,
        \`policy_rank\` tinyint unsigned NULL,
        \`payer_type\` tinyint unsigned NULL COMMENT 'CMS payer program category; Suno API field is coverage_type',
        \`policyholder_relationship\` tinyint unsigned NULL,
        \`verified_at\` datetime(3) NULL,
        \`ehr_updated_at\` datetime(3) NULL,
        \`ehr_carrier_id\` varchar(64) NULL,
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
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_patient_policy\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_patient\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_source_capture\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_ingestion_run\``)
  }
}
