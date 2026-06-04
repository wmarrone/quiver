import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * CDR phase 2 (slice 1): appointment types and visits.
 */
export class CdrVisitAndAppointmentType1745645100008 implements MigrationInterface {
  name = 'CdrVisitAndAppointmentType1745645100008'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_appointment_type\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(128) NULL,
        \`name\` varchar(255) NOT NULL,
        \`color\` char(7) NULL,
        \`default_duration_seconds\` int unsigned NULL,
        \`is_web_schedule\` tinyint(1) NOT NULL DEFAULT 0,
        \`quiver_appointment_type_key\` varchar(40) NULL,
        \`ehr_general_type\` tinyint unsigned NULL,
        \`ehr_patient_visibility\` tinyint unsigned NULL,
        \`ehr_updated_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_appointment_type_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_appointment_type_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_appointment_type_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_appointment_type_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_appointment_type_org_quiver_key\` (\`org_id\`, \`quiver_appointment_type_key\`),
        CONSTRAINT \`FK_cdr_appointment_type_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_appointment_type_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_visit\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`patient_id\` int NOT NULL,
        \`location_id\` int NULL,
        \`provider_ehr_user_id\` int NULL,
        \`appointment_type_id\` int NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(128) NULL,
        \`ehr_provider_id\` varchar(128) NULL,
        \`ehr_appointment_type_id\` varchar(40) NULL,
        \`scheduled_at\` datetime(3) NULL,
        \`scheduled_end_at\` datetime(3) NULL,
        \`started_at\` datetime(3) NULL,
        \`ended_at\` datetime(3) NULL,
        \`status\` varchar(20) NULL,
        \`ehr_status_code\` tinyint unsigned NULL,
        \`ehr_outcome_code\` tinyint unsigned NULL,
        \`notes\` text NULL,
        \`ehr_updated_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_visit_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_visit_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_visit_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_visit_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_visit_patient_scheduled\` (\`org_id\`, \`patient_id\`, \`scheduled_at\`),
        KEY \`IX_cdr_visit_org_location\` (\`org_id\`, \`location_id\`),
        KEY \`IX_cdr_visit_org_provider\` (\`org_id\`, \`provider_ehr_user_id\`),
        KEY \`IX_cdr_visit_org_appointment_type\` (\`org_id\`, \`appointment_type_id\`),
        CONSTRAINT \`FK_cdr_visit_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_visit_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_visit_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_visit_provider\` FOREIGN KEY (\`provider_ehr_user_id\`) REFERENCES \`cdr_ehr_user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_visit_appointment_type\` FOREIGN KEY (\`appointment_type_id\`) REFERENCES \`cdr_appointment_type\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_visit_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_visit\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_appointment_type\``)
  }
}
