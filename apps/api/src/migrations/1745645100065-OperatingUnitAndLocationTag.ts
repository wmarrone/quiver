/**
 * Within-practice grouping: non-overlapping operating_unit (FK on location)
 * and overlapping location_tag (+ assignment join). Also binds vcp_plan_unit
 * to an optional operating unit.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class OperatingUnitAndLocationTag1745645100065 implements MigrationInterface {
  name = 'OperatingUnitAndLocationTag1745645100065'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`operating_unit\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`name\` varchar(255) NOT NULL,
        \`code\` varchar(64) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_operating_unit_slug\` (\`slug\`),
        KEY \`IX_operating_unit_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_operating_unit_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`location_tag\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`name\` varchar(255) NOT NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_location_tag_slug\` (\`slug\`),
        KEY \`IX_location_tag_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_location_tag_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`location_tag_assignment\` (
        \`location_tag_id\` int NOT NULL,
        \`location_id\` int NOT NULL,
        PRIMARY KEY (\`location_tag_id\`, \`location_id\`),
        KEY \`IX_location_tag_assignment_location\` (\`location_id\`),
        CONSTRAINT \`FK_location_tag_assignment_tag\` FOREIGN KEY (\`location_tag_id\`) REFERENCES \`location_tag\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_location_tag_assignment_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      ALTER TABLE \`location\`
        ADD COLUMN \`operating_unit_id\` int NULL AFTER \`org_id\`,
        ADD KEY \`IX_location_operating_unit\` (\`operating_unit_id\`),
        ADD CONSTRAINT \`FK_location_operating_unit\` FOREIGN KEY (\`operating_unit_id\`) REFERENCES \`operating_unit\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
    `)

    await queryRunner.query(`
      ALTER TABLE \`vcp_plan_unit\`
        ADD COLUMN \`operating_unit_id\` int NULL AFTER \`location_id\`,
        ADD KEY \`IX_vcp_plan_unit_operating_unit\` (\`operating_unit_id\`),
        ADD CONSTRAINT \`FK_vcp_plan_unit_operating_unit\` FOREIGN KEY (\`operating_unit_id\`) REFERENCES \`operating_unit\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan_unit\`
        DROP FOREIGN KEY \`FK_vcp_plan_unit_operating_unit\`,
        DROP KEY \`IX_vcp_plan_unit_operating_unit\`,
        DROP COLUMN \`operating_unit_id\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`location\`
        DROP FOREIGN KEY \`FK_location_operating_unit\`,
        DROP KEY \`IX_location_operating_unit\`,
        DROP COLUMN \`operating_unit_id\`
    `)
    await queryRunner.query(`DROP TABLE IF EXISTS \`location_tag_assignment\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`location_tag\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`operating_unit\``)
  }
}
