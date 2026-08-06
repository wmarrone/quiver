import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Shared rate-limit hit counters so express-rate-limit state spans ECS tasks
 * (AUDIT-006). Expand-only: new table only.
 */
export class RateLimitHit1745645100060 implements MigrationInterface {
  name = 'RateLimitHit1745645100060'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`rate_limit_hit\` (
        \`limit_key\` varchar(255) NOT NULL,
        \`hits\` int NOT NULL DEFAULT 0,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`limit_key\`),
        KEY \`IX_rate_limit_hit_expires\` (\`expires_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`rate_limit_hit\``)
  }
}
