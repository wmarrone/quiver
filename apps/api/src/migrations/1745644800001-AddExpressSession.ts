import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Add server-side `express_session` for Passport + session cookies.
 * Expand-only (Plan 01 §9.2).
 */
export class AddExpressSession1745644800001 implements MigrationInterface {
  name = "AddExpressSession1745644800001";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`express_session\` (
        \`sid\` varchar(128) NOT NULL,
        \`data\` longtext NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`sid\`),
        KEY \`IX_express_session_expires\` (\`expires_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`express_session\``);
  }
}
