import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * CDR phase 2b (slice 2): patient measures from Suno NOAH sessions.
 * Requires `1745645100010-CdrPatientDevice` for `device_id` FK.
 */
export class CdrPatientMeasure1745645100011 implements MigrationInterface {
  name = 'CdrPatientMeasure1745645100011'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_patient_measure\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`patient_id\` int NOT NULL,
        \`visit_id\` bigint NULL,
        \`device_id\` int NULL,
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
        KEY \`IX_cdr_patient_measure_device\` (\`org_id\`, \`device_id\`),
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
        CONSTRAINT \`FK_cdr_patient_measure_device\` FOREIGN KEY (\`device_id\`) REFERENCES \`cdr_patient_device\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_measure_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_patient_measure\``)
  }
}
