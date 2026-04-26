import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Join table for user ↔ location (many-to-many). Expand-only per Plan 01 §9.2.
 */
export class UserLocation1745644800003 implements MigrationInterface {
  name = 'UserLocation1745644800003'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`user_location\` (
        \`user_id\` int NOT NULL,
        \`location_id\` int NOT NULL,
        PRIMARY KEY (\`user_id\`, \`location_id\`),
        KEY \`IX_user_location_location\` (\`location_id\`),
        CONSTRAINT \`FK_user_location_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_user_location_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`user_location\``)
  }
}
