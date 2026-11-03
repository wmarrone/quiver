import type { MigrationInterface, QueryRunner } from 'typeorm'

export class AssistantWriteIdempotency1745645100123 implements MigrationInterface {
  name = 'AssistantWriteIdempotency1745645100123'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`assistant_write_idempotency\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`user_id\` int NOT NULL,
        \`idempotency_key\` varchar(64) NOT NULL,
        \`resource\` varchar(64) NOT NULL,
        \`data_hash\` char(64) NOT NULL,
        \`result_json\` text NULL,
        \`created_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_assistant_write_idempotency_user_key\` (\`user_id\`, \`idempotency_key\`),
        KEY \`IX_assistant_write_idempotency_user_created\` (\`user_id\`, \`created_at\`),
        CONSTRAINT \`FK_assistant_write_idempotency_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `assistant_write_idempotency`')
  }
}
