/**
 * Adds operational fields to `location` and creates structured `location_hours`
 * for weekly open/close windows (supports split shifts via multiple rows/day).
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class LocationEnhancementsAndHours1745645100044 implements MigrationInterface {
  name = 'LocationEnhancementsAndHours1745645100044'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\`
        ADD COLUMN \`clinic_type\` tinyint unsigned NULL AFTER \`email\`,
        ADD COLUMN \`fax\` varchar(40) NULL AFTER \`clinic_type\`,
        ADD COLUMN \`website\` varchar(512) NULL AFTER \`fax\`,
        ADD COLUMN \`tax_id\` varchar(32) NULL AFTER \`website\`,
        ADD COLUMN \`square_footage\` int unsigned NULL AFTER \`tax_id\`,
        ADD COLUMN \`treatment_room_count\` smallint unsigned NULL AFTER \`square_footage\`,
        ADD COLUMN \`internal_code\` varchar(64) NULL AFTER \`treatment_room_count\`,
        ADD COLUMN \`time_zone\` varchar(40) NULL AFTER \`internal_code\`,
        ADD COLUMN \`tenure\` tinyint unsigned NULL AFTER \`time_zone\`,
        ADD COLUMN \`has_mortgage\` tinyint(1) NULL AFTER \`tenure\`,
        ADD COLUMN \`occupied_since\` date NULL AFTER \`has_mortgage\`,
        ADD COLUMN \`operating_schedule\` tinyint unsigned NULL AFTER \`occupied_since\`,
        ADD COLUMN \`operational_status\` tinyint unsigned NULL AFTER \`operating_schedule\`,
        ADD COLUMN \`acquired_date\` date NULL AFTER \`operational_status\`
    `)

    await queryRunner.query(`
      CREATE TABLE \`location_hours\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`location_id\` int NOT NULL,
        \`day_of_week\` tinyint unsigned NOT NULL,
        \`opens_at\` time NULL,
        \`closes_at\` time NULL,
        \`is_closed\` tinyint(1) NOT NULL DEFAULT 0,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        KEY \`IX_location_hours_location\` (\`location_id\`),
        CONSTRAINT \`FK_location_hours_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`location_hours\``)
    await queryRunner.query(`
      ALTER TABLE \`location\`
        DROP COLUMN \`acquired_date\`,
        DROP COLUMN \`operational_status\`,
        DROP COLUMN \`operating_schedule\`,
        DROP COLUMN \`occupied_since\`,
        DROP COLUMN \`has_mortgage\`,
        DROP COLUMN \`tenure\`,
        DROP COLUMN \`time_zone\`,
        DROP COLUMN \`internal_code\`,
        DROP COLUMN \`treatment_room_count\`,
        DROP COLUMN \`square_footage\`,
        DROP COLUMN \`tax_id\`,
        DROP COLUMN \`website\`,
        DROP COLUMN \`fax\`,
        DROP COLUMN \`clinic_type\`
    `)
  }
}
