/**
 * @migration-contract: location_ehr_projection_drop_cdr_clinic
 * @migration-phase: contract
 * @released-with: suno-hub-cdr-patient-sync
 *   Consolidates Suno clinic ingest into `location` (EHR projection columns,
 *   backfill from `cdr_clinic`) then drops `cdr_clinic`. API and ingest code
 *   that referenced `cdr_clinic` are removed or retargeted to `location` in
 *   the same release so no running version reads or writes the dropped table
 *   after `up()` executes.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class LocationEhrProjectionAndDropCdrClinic1745645100006 implements MigrationInterface {
  name = 'LocationEhrProjectionAndDropCdrClinic1745645100006'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\`
        MODIFY COLUMN \`state\` varchar(100) NULL,
        MODIFY COLUMN \`country\` varchar(2) NULL,
        ADD COLUMN \`ehr_system\` tinyint unsigned NULL AFTER \`org_id\`,
        ADD COLUMN \`ehr_id\` varchar(128) NULL AFTER \`ehr_system\`,
        ADD COLUMN \`source_capture_id\` bigint NULL AFTER \`ehr_id\`,
        ADD COLUMN \`ehr_updated_at\` datetime(3) NULL AFTER \`phone\`,
        ADD COLUMN \`phone_type\` tinyint unsigned NULL AFTER \`ehr_updated_at\`,
        ADD COLUMN \`email\` varchar(320) NULL AFTER \`phone_type\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`location\`
        ADD UNIQUE KEY \`UQ_location_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        ADD KEY \`IX_location_org_source_capture\` (\`org_id\`, \`source_capture_id\`),
        ADD CONSTRAINT \`FK_location_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
    `)

    await queryRunner.query(`
      INSERT INTO \`location\` (
        \`slug\`, \`org_id\`, \`ehr_system\`, \`ehr_id\`, \`source_capture_id\`,
        \`name\`, \`type\`,
        \`address_line1\`, \`address_line2\`, \`city\`, \`state\`, \`postal_code\`, \`country\`,
        \`phone\`, \`ehr_updated_at\`, \`phone_type\`, \`email\`,
        \`deactivated_at\`, \`created_at\`, \`updated_at\`
      )
      SELECT
        c.\`slug\`, c.\`org_id\`, c.\`ehr_system\`, c.\`ehr_id\`, c.\`source_capture_id\`,
        COALESCE(c.\`name\`, 'Clinic'), 'physical',
        c.\`address_line1\`, c.\`address_line2\`, c.\`city\`, c.\`state\`, c.\`postal_code\`,
        COALESCE(c.\`country\`, 'US'),
        c.\`phone\`, c.\`ehr_updated_at\`, c.\`phone_type\`, c.\`email\`,
        c.\`deactivated_at\`, c.\`created_at\`, c.\`updated_at\`
      FROM \`cdr_clinic\` c
      WHERE c.\`ehr_id\` IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM \`location\` l
          WHERE l.\`org_id\` = c.\`org_id\`
            AND l.\`ehr_system\` = c.\`ehr_system\`
            AND l.\`ehr_id\` = c.\`ehr_id\`
        )
    `)

    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_clinic\``)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_clinic\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(128) NULL,
        \`name\` varchar(255) NULL,
        \`address_line1\` varchar(255) NULL,
        \`address_line2\` varchar(255) NULL,
        \`city\` varchar(100) NULL,
        \`state\` varchar(100) NULL,
        \`country\` char(2) NULL,
        \`postal_code\` varchar(20) NULL,
        \`phone\` varchar(40) NULL,
        \`phone_type\` tinyint unsigned NULL,
        \`email\` varchar(320) NULL,
        \`ehr_updated_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_clinic_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_clinic_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_clinic_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_clinic_org_created\` (\`org_id\`, \`created_at\`),
        CONSTRAINT \`FK_cdr_clinic_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_clinic_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      INSERT INTO \`cdr_clinic\` (
        \`slug\`, \`org_id\`, \`source_capture_id\`, \`ehr_system\`, \`ehr_id\`,
        \`name\`, \`address_line1\`, \`address_line2\`, \`city\`, \`state\`, \`country\`,
        \`postal_code\`, \`phone\`, \`phone_type\`, \`email\`, \`ehr_updated_at\`,
        \`deactivated_at\`, \`created_at\`, \`updated_at\`
      )
      SELECT
        l.\`slug\`, l.\`org_id\`, l.\`source_capture_id\`, l.\`ehr_system\`, l.\`ehr_id\`,
        l.\`name\`, l.\`address_line1\`, l.\`address_line2\`, l.\`city\`, l.\`state\`, l.\`country\`,
        l.\`postal_code\`, l.\`phone\`, l.\`phone_type\`, l.\`email\`, l.\`ehr_updated_at\`,
        l.\`deactivated_at\`, l.\`created_at\`, l.\`updated_at\`
      FROM \`location\` l
      WHERE l.\`ehr_id\` IS NOT NULL AND l.\`source_capture_id\` IS NOT NULL
    `)

    await queryRunner.query(`
      ALTER TABLE \`location\`
        DROP FOREIGN KEY \`FK_location_source_capture\`,
        DROP INDEX \`IX_location_org_source_capture\`,
        DROP INDEX \`UQ_location_org_ehr\`,
        DROP COLUMN \`email\`,
        DROP COLUMN \`phone_type\`,
        DROP COLUMN \`ehr_updated_at\`,
        DROP COLUMN \`source_capture_id\`,
        DROP COLUMN \`ehr_id\`,
        DROP COLUMN \`ehr_system\`,
        MODIFY COLUMN \`state\` varchar(50) NULL,
        MODIFY COLUMN \`country\` varchar(2) NOT NULL DEFAULT 'US'
    `)
  }
}
