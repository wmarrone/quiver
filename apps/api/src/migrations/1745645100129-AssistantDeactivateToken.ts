import type { MigrationInterface, QueryRunner } from 'typeorm'

export class AssistantDeactivateToken1745645100129 implements MigrationInterface {
  name = 'AssistantDeactivateToken1745645100129'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`assistant_deactivate_token\` (
        \`token\` char(64) NOT NULL,
        \`user_id\` int NOT NULL,
        \`grant_id\` int NOT NULL,
        \`resource\` varchar(32) NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`record_updated_at\` varchar(32) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        \`claimed_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`token\`),
        KEY \`IX_assistant_deactivate_token_user_created\` (\`user_id\`, \`created_at\`),
        CONSTRAINT \`FK_assistant_deactivate_token_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `assistant_deactivate_token`')
  }
}
