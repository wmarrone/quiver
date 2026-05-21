import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * CDR phase 2: visit, billing, device, and measure tables.
 *
 * NOT registered in `data-source.ts` until phase 2 ships. After patient ingest is
 * live, move this file to `src/migrations/` (update timestamp if newer migrations
 * landed), register the class, restore entities from `entities/deferred/`, and run
 * `pnpm migration:run`.
 *
 * Requires phase 1: `1745645100001-CdrInitialSchema` (provenance + patient + policy).
 */
export class CdrClinicalEntitiesPhase21745645100004 implements MigrationInterface {
  name = 'CdrClinicalEntitiesPhase21745645100004'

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
  }
}
