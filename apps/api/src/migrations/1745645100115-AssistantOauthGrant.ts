import type { MigrationInterface, QueryRunner } from 'typeorm'

export class AssistantOauthGrant1745645100115 implements MigrationInterface {
  name = 'AssistantOauthGrant1745645100115'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`assistant_oauth_grant\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` char(24) NOT NULL,
        \`user_id\` int NOT NULL,
        \`oauth_client_id\` varchar(128) NOT NULL,
        \`cognito_username\` varchar(255) NOT NULL,
        \`status\` varchar(16) NOT NULL,
        \`generation\` int NOT NULL DEFAULT 1,
        \`cognito_origin_jti\` varchar(128) NULL,
        \`cognito_refresh_ciphertext\` text NULL,
        \`connector_refresh_hash\` char(64) NULL,
        \`previous_connector_refresh_hash\` char(64) NULL,
        \`refresh_generation\` int NOT NULL DEFAULT 0,
        \`connector_refresh_expires_at\` datetime(3) NULL,
        \`connector_refresh_idle_expires_at\` datetime(3) NULL,
        \`connected_at\` datetime(3) NOT NULL,
        \`revoked_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_assistant_oauth_grant_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_assistant_oauth_grant_user_client\` (\`user_id\`, \`oauth_client_id\`),
        UNIQUE KEY \`UQ_assistant_oauth_grant_connector_hash\` (\`connector_refresh_hash\`),
        UNIQUE KEY \`UQ_assistant_oauth_grant_previous_hash\` (\`previous_connector_refresh_hash\`),
        CONSTRAINT \`FK_assistant_oauth_grant_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`assistant_oauth_transaction\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` char(24) NOT NULL,
        \`kind\` varchar(16) NOT NULL,
        \`user_id\` int NULL,
        \`connector_redirect_uri\` varchar(512) NULL,
        \`connector_state\` varchar(512) NULL,
        \`connector_code_challenge\` varchar(128) NULL,
        \`cognito_pkce_verifier_ciphertext\` text NULL,
        \`cognito_refresh_ciphertext\` text NULL,
        \`cognito_username\` varchar(255) NULL,
        \`cognito_origin_jti\` varchar(128) NULL,
        \`cognito_state_hash\` char(64) NOT NULL,
        \`nonce_hash\` char(64) NOT NULL,
        \`csrf_token_hash\` char(64) NOT NULL,
        \`authorization_code_hash\` char(64) NULL,
        \`expires_at\` datetime(3) NOT NULL,
        \`code_expires_at\` datetime(3) NULL,
        \`consumed_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_assistant_oauth_transaction_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_assistant_oauth_transaction_state\` (\`cognito_state_hash\`),
        UNIQUE KEY \`UQ_assistant_oauth_transaction_code\` (\`authorization_code_hash\`),
        KEY \`IX_assistant_oauth_transaction_expires\` (\`expires_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `assistant_oauth_transaction`')
    await queryRunner.query('DROP TABLE IF EXISTS `assistant_oauth_grant`')
  }
}
