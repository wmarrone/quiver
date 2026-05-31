import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * CDR phase 2b (slice 1): patient devices from Suno `/v1/devices/` + NOAH enrichment.
 */
export class CdrPatientDevice1745645100010 implements MigrationInterface {
  name = 'CdrPatientDevice1745645100010'

  public async up(queryRunner: QueryRunner): Promise<void> {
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
        \`observed_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_patient_device_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_patient_device_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_patient_device_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_patient_device_org_created\` (\`org_id\`, \`created_at\`),
        KEY \`IX_cdr_patient_device_patient\` (\`org_id\`, \`patient_id\`),
        KEY \`IX_cdr_patient_device_patient_ear_obs\` (\`org_id\`, \`patient_id\`, \`ear\`, \`observed_at\`),
        CONSTRAINT \`FK_cdr_patient_device_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_device_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_patient_device_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_patient_device\``)
  }
}
