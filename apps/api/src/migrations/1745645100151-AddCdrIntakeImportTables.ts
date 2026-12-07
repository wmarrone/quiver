import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Expand-only schema for QVR-221 (Suno intake form import, versioning,
 * drift detection, per-submission unmatched queue, and dedicated visit-day lease).
 *
 * Timestamp 1745645100151 sits strictly after master (149) and QVR-45 (150).
 */
export class AddCdrIntakeImportTables1745645100151 implements MigrationInterface {
  name = 'AddCdrIntakeImportTables1745645100151'

  private async tableExists(queryRunner: QueryRunner, tableName: string): Promise<boolean> {
    const existing = (await queryRunner.query(
      `SELECT COUNT(*) AS cnt
         FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = ?`,
      [tableName],
    )) as Array<{ cnt: string | number }>
    return Number(existing[0]?.cnt ?? 0) > 0
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await this.tableExists(queryRunner, 'cdr_intake_form_assignment'))) {
      await queryRunner.query(`
        CREATE TABLE \`cdr_intake_form_assignment\` (
          \`id\` bigint NOT NULL AUTO_INCREMENT,
          \`slug\` varchar(24) NOT NULL,
          \`org_id\` int NOT NULL,
          \`suno_form_id\` varchar(64) NOT NULL,
          \`suno_form_title\` varchar(255) NULL,
          \`active_mapping_version_id\` bigint NULL,
          \`created_by_user_id\` int NULL,
          \`updated_by_user_id\` int NULL,
          \`deleted_at\` datetime(3) NULL,
          \`active_org_id\` int GENERATED ALWAYS AS (IF(\`deleted_at\` IS NULL, \`org_id\`, NULL)) STORED,
          \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`UQ_cdr_intake_form_assignment_slug\` (\`slug\`),
          UNIQUE KEY \`UQ_cdr_intake_form_assignment_active_org\` (\`active_org_id\`),
          KEY \`IX_cdr_intake_form_assignment_org\` (\`org_id\`),
          CONSTRAINT \`FK_cdr_intake_form_assignment_org\`
            FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_form_assignment_created_by\`
            FOREIGN KEY (\`created_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL,
          CONSTRAINT \`FK_cdr_intake_form_assignment_updated_by\`
            FOREIGN KEY (\`updated_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `)
    }

    if (!(await this.tableExists(queryRunner, 'cdr_intake_mapping_version'))) {
      await queryRunner.query(`
        CREATE TABLE \`cdr_intake_mapping_version\` (
          \`id\` bigint NOT NULL AUTO_INCREMENT,
          \`slug\` varchar(24) NOT NULL,
          \`assignment_id\` bigint NOT NULL,
          \`org_id\` int NOT NULL,
          \`version_number\` int unsigned NOT NULL,
          \`definition_slug\` varchar(120) NOT NULL,
          \`definition_version\` int unsigned NOT NULL,
          \`source_schema_fingerprint\` char(64) NOT NULL,
          \`source_schema_json\` json NOT NULL,
          \`header_roles_json\` json NOT NULL,
          \`concept_mappings_json\` json NOT NULL,
          \`consent_mappings_json\` json NOT NULL,
          \`section_verification_json\` json NOT NULL,
          \`dssi11_mapping_json\` json NULL,
          \`created_by_user_id\` int NULL,
          \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`UQ_cdr_intake_mapping_version_slug\` (\`slug\`),
          UNIQUE KEY \`UQ_cdr_intake_mapping_version_assign_ver\` (\`assignment_id\`, \`version_number\`),
          KEY \`IX_cdr_intake_mapping_version_org\` (\`org_id\`),
          CONSTRAINT \`FK_cdr_intake_mapping_version_assignment\`
            FOREIGN KEY (\`assignment_id\`) REFERENCES \`cdr_intake_form_assignment\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_mapping_version_org\`
            FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_mapping_version_created_by\`
            FOREIGN KEY (\`created_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `)
    }

    if (!(await this.tableExists(queryRunner, 'cdr_intake_drift_event'))) {
      await queryRunner.query(`
        CREATE TABLE \`cdr_intake_drift_event\` (
          \`id\` bigint NOT NULL AUTO_INCREMENT,
          \`slug\` varchar(24) NOT NULL,
          \`org_id\` int NOT NULL,
          \`assignment_id\` bigint NOT NULL,
          \`mapping_version_id\` bigint NOT NULL,
          \`ingestion_run_id\` bigint NULL,
          \`submissions_checked_count\` int unsigned NOT NULL DEFAULT 0,
          \`drifted_submissions_count\` int unsigned NOT NULL DEFAULT 0,
          \`unknown_question_ids_json\` json NOT NULL,
          \`missing_question_ids_json\` json NOT NULL,
          \`changed_option_question_ids_json\` json NOT NULL,
          \`detected_at\` datetime(3) NOT NULL,
          \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`UQ_cdr_intake_drift_event_slug\` (\`slug\`),
          KEY \`IX_cdr_intake_drift_event_org_detected\` (\`org_id\`, \`detected_at\`),
          KEY \`IX_cdr_intake_drift_event_mapping_detected\` (\`mapping_version_id\`, \`detected_at\`),
          CONSTRAINT \`FK_cdr_intake_drift_event_org\`
            FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_drift_event_assignment\`
            FOREIGN KEY (\`assignment_id\`) REFERENCES \`cdr_intake_form_assignment\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_drift_event_mapping_version\`
            FOREIGN KEY (\`mapping_version_id\`) REFERENCES \`cdr_intake_mapping_version\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_drift_event_run\`
            FOREIGN KEY (\`ingestion_run_id\`) REFERENCES \`cdr_ingestion_run\` (\`id\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `)
    }

    if (!(await this.tableExists(queryRunner, 'cdr_intake_snapshot'))) {
      await queryRunner.query(`
        CREATE TABLE \`cdr_intake_snapshot\` (
          \`id\` bigint NOT NULL AUTO_INCREMENT,
          \`slug\` varchar(24) NOT NULL,
          \`org_id\` int NOT NULL,
          \`assignment_id\` bigint NOT NULL,
          \`mapping_version_id\` bigint NOT NULL,
          \`source_capture_id\` bigint NOT NULL,
          \`suno_form_id\` varchar(64) NOT NULL,
          \`suno_submission_id\` varchar(128) NOT NULL,
          \`suno_patient_id\` varchar(128) NULL,
          \`suno_appointment_id\` varchar(128) NULL,
          \`snapshot_version\` int unsigned NOT NULL,
          \`canonical_answers_sha256\` char(64) NOT NULL,
          \`definition_slug\` varchar(120) NOT NULL,
          \`definition_version\` int unsigned NOT NULL,
          \`submitted_name\` varchar(255) NULL,
          \`submitted_email\` varchar(255) NULL,
          \`original_submitted_at\` datetime(3) NOT NULL,
          \`submitted_at\` datetime(3) NOT NULL,
          \`suno_updated_at\` datetime(3) NOT NULL,
          \`imported_at\` datetime(3) NOT NULL,
          \`answers_json\` json NOT NULL,
          \`section_verification_json\` json NOT NULL,
          \`concept_verification_json\` json NOT NULL,
          \`completeness_json\` json NOT NULL,
          \`dssi11_json\` json NOT NULL,
          \`imported_consents_json\` json NOT NULL,
          \`unmapped_answers_json\` json NOT NULL,
          \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`UQ_cdr_intake_snapshot_slug\` (\`slug\`),
          UNIQUE KEY \`UQ_cdr_intake_snapshot_sub_ver\` (\`org_id\`, \`suno_submission_id\`, \`snapshot_version\`),
          KEY \`IX_cdr_intake_snapshot_capture\` (\`source_capture_id\`),
          KEY \`IX_cdr_intake_snapshot_org_submitted\` (\`org_id\`, \`submitted_at\`),
          CONSTRAINT \`FK_cdr_intake_snapshot_org\`
            FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_snapshot_assignment\`
            FOREIGN KEY (\`assignment_id\`) REFERENCES \`cdr_intake_form_assignment\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_snapshot_mapping_version\`
            FOREIGN KEY (\`mapping_version_id\`) REFERENCES \`cdr_intake_mapping_version\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_snapshot_source_capture\`
            FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `)
    }

    if (!(await this.tableExists(queryRunner, 'cdr_intake_snapshot_link'))) {
      await queryRunner.query(`
        CREATE TABLE \`cdr_intake_snapshot_link\` (
          \`snapshot_id\` bigint NOT NULL,
          \`org_id\` int NOT NULL,
          \`patient_id\` int NULL,
          \`visit_id\` bigint NULL,
          \`unmatched_reason\` varchar(32) NULL,
          \`linked_at\` datetime(3) NULL,
          \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`snapshot_id\`),
          KEY \`IX_cdr_intake_snapshot_link_org_patient\` (\`org_id\`, \`patient_id\`),
          KEY \`IX_cdr_intake_snapshot_link_org_visit\` (\`org_id\`, \`visit_id\`),
          KEY \`IX_cdr_intake_snapshot_link_org_unmatched\` (\`org_id\`, \`unmatched_reason\`, \`snapshot_id\`),
          CONSTRAINT \`FK_cdr_intake_snapshot_link_snapshot\`
            FOREIGN KEY (\`snapshot_id\`) REFERENCES \`cdr_intake_snapshot\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_snapshot_link_org\`
            FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_snapshot_link_patient\`
            FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE SET NULL,
          CONSTRAINT \`FK_cdr_intake_snapshot_link_visit\`
            FOREIGN KEY (\`visit_id\`) REFERENCES \`cdr_visit\` (\`id\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `)
    }

    if (!(await this.tableExists(queryRunner, 'cdr_intake_sync_state'))) {
      await queryRunner.query(`
        CREATE TABLE \`cdr_intake_sync_state\` (
          \`org_id\` int NOT NULL,
          \`submissions_updated_through\` datetime(3) NULL,
          \`last_run_id\` bigint NULL,
          \`last_synced_at\` datetime(3) NULL,
          \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
          PRIMARY KEY (\`org_id\`),
          CONSTRAINT \`FK_cdr_intake_sync_state_org\`
            FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
          CONSTRAINT \`FK_cdr_intake_sync_state_run\`
            FOREIGN KEY (\`last_run_id\`) REFERENCES \`cdr_ingestion_run\` (\`id\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `)
    }

    if (!(await this.tableExists(queryRunner, 'cdr_intake_visit_day_lease'))) {
      await queryRunner.query(`
        CREATE TABLE \`cdr_intake_visit_day_lease\` (
          \`org_id\` int NOT NULL,
          \`holder\` varchar(128) NOT NULL,
          \`acquired_at\` datetime(3) NOT NULL,
          \`expires_at\` datetime(3) NOT NULL,
          PRIMARY KEY (\`org_id\`),
          CONSTRAINT \`FK_cdr_intake_visit_day_lease_org\`
            FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `)
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const dropOrder = [
      'cdr_intake_visit_day_lease',
      'cdr_intake_sync_state',
      'cdr_intake_snapshot_link',
      'cdr_intake_snapshot',
      'cdr_intake_drift_event',
      'cdr_intake_mapping_version',
      'cdr_intake_form_assignment',
    ] as const
    for (const table of dropOrder) {
      if (await this.tableExists(queryRunner, table)) {
        await queryRunner.query(`DROP TABLE \`${table}\``)
      }
    }
  }
}
