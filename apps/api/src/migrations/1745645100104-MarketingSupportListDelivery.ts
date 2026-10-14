import type { MigrationInterface, QueryRunner } from 'typeorm'

export class MarketingSupportListDelivery1745645100104 implements MigrationInterface {
  name = 'MarketingSupportListDelivery1745645100104'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`marketing_support_list\`
        ADD COLUMN \`webhook_url\` varchar(2048) NULL,
        ADD COLUMN \`webhook_method\` varchar(8) NULL,
        ADD COLUMN \`webhook_template\` text NULL,
        ADD COLUMN \`webhook_headers_json\` text NULL
    `)

    await queryRunner.query(`
      CREATE TABLE \`marketing_support_list_delivery\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`list_id\` int NOT NULL,
        \`kind\` varchar(16) NOT NULL,
        \`status\` varchar(16) NOT NULL,
        \`row_count\` int NOT NULL DEFAULT 0,
        \`error_code\` varchar(64) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_msld_slug\` (\`slug\`),
        KEY \`IX_msld_org_list\` (\`org_id\`, \`list_id\`, \`created_at\`),
        CONSTRAINT \`FK_msld_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_msld_list\` FOREIGN KEY (\`list_id\`) REFERENCES \`marketing_support_list\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`marketing_support_list_download_grant\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`list_id\` int NOT NULL,
        \`token_hash\` char(64) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        \`redeemed_at\` datetime(3) NULL,
        \`revoked_at\` datetime(3) NULL,
        \`member_slugs_json\` json NOT NULL,
        \`column_keys_json\` json NOT NULL,
        \`created_by_user_id\` int NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_msldg_slug\` (\`slug\`),
        KEY \`IX_msldg_token_hash\` (\`token_hash\`),
        KEY \`IX_msldg_org_list\` (\`org_id\`, \`list_id\`),
        CONSTRAINT \`FK_msldg_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_msldg_list\` FOREIGN KEY (\`list_id\`) REFERENCES \`marketing_support_list\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_msldg_user\` FOREIGN KEY (\`created_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`marketing_support_list_download_grant\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`marketing_support_list_delivery\``)
    await queryRunner.query(`
      ALTER TABLE \`marketing_support_list\`
        DROP COLUMN \`webhook_headers_json\`,
        DROP COLUMN \`webhook_template\`,
        DROP COLUMN \`webhook_method\`,
        DROP COLUMN \`webhook_url\`
    `)
  }
}
