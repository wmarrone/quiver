/**
 * Creates org-scoped `equipment` and M:N `equipment_location` join tables.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class EquipmentAndEquipmentLocation1745645100046 implements MigrationInterface {
  name = 'EquipmentAndEquipmentLocation1745645100046'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`equipment\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`category\` tinyint unsigned NOT NULL,
        \`equipment_type\` tinyint unsigned NOT NULL,
        \`make\` varchar(255) NULL,
        \`model\` varchar(255) NULL,
        \`serial_number\` varchar(255) NULL,
        \`purchase_cost\` decimal(12,2) NULL,
        \`current_value\` decimal(12,2) NULL,
        \`purchase_date\` date NULL,
        \`warranty_expiration\` date NULL,
        \`condition\` tinyint unsigned NULL,
        \`is_spare\` tinyint(1) NOT NULL DEFAULT 0,
        \`notes\` text NULL,
        \`calibration_date\` date NULL,
        \`calibration_due_date\` date NULL,
        \`assigned_to_user_id\` int NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_equipment_slug\` (\`slug\`),
        KEY \`IX_equipment_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_equipment_assigned_to_user\` (\`assigned_to_user_id\`),
        CONSTRAINT \`FK_equipment_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_equipment_assigned_to_user\` FOREIGN KEY (\`assigned_to_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`equipment_location\` (
        \`equipment_id\` int NOT NULL,
        \`location_id\` int NOT NULL,
        PRIMARY KEY (\`equipment_id\`, \`location_id\`),
        KEY \`IX_equipment_location_location\` (\`location_id\`),
        CONSTRAINT \`FK_equipment_location_equipment\` FOREIGN KEY (\`equipment_id\`) REFERENCES \`equipment\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_equipment_location_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`equipment_location\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`equipment\``)
  }
}
