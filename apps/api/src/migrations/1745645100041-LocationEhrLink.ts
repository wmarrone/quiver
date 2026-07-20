/**
 * @migration-contract: location_ehr_link_expand
 * @migration-phase: expand
 * Normalizes EHR clinic identity out of `location` into `location_ehr_link`
 * so one operational Location can map to many EHR clinic records.
 * Inline `location.ehr_*` columns remain until the contract migration.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class LocationEhrLink1745645100041 implements MigrationInterface {
  name = 'LocationEhrLink1745645100041'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`location_ehr_link\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`location_id\` int NOT NULL,
        \`ehr_system\` tinyint unsigned NOT NULL,
        \`ehr_id\` varchar(128) NOT NULL,
        \`source_capture_id\` bigint NULL,
        \`ehr_name\` varchar(255) NULL,
        \`ehr_updated_at\` datetime(3) NULL,
        \`ehr_created_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_location_ehr_link_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_location_ehr_link_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_location_ehr_link_org_location\` (\`org_id\`, \`location_id\`),
        CONSTRAINT \`FK_location_ehr_link_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_location_ehr_link_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_location_ehr_link_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    // Backfill one link per location that already carries an EHR identity.
    // Slug: 24 lowercase hex chars from UUID (subset of generateSlug alphabet).
    await queryRunner.query(`
      INSERT INTO \`location_ehr_link\` (
        \`slug\`, \`org_id\`, \`location_id\`, \`ehr_system\`, \`ehr_id\`,
        \`source_capture_id\`, \`ehr_name\`, \`ehr_updated_at\`, \`ehr_created_at\`,
        \`deactivated_at\`, \`created_at\`, \`updated_at\`
      )
      SELECT
        LOWER(LEFT(REPLACE(UUID(), '-', ''), 24)),
        l.\`org_id\`,
        l.\`id\`,
        l.\`ehr_system\`,
        l.\`ehr_id\`,
        l.\`source_capture_id\`,
        l.\`name\`,
        l.\`ehr_updated_at\`,
        l.\`ehr_created_at\`,
        l.\`deactivated_at\`,
        l.\`created_at\`,
        l.\`updated_at\`
      FROM \`location\` l
      WHERE l.\`ehr_id\` IS NOT NULL
        AND l.\`ehr_system\` IS NOT NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`location_ehr_link\``)
  }
}
