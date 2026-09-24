import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * NOAH ES app-authorization connection and approval-link tables (FEAT-50 Increment-001).
 * Separate from `org_ehr_connection`. No enabled feature-grant backfill.
 */
export class NoahEsConnection1745645100106 implements MigrationInterface {
  name = 'NoahEsConnection1745645100106'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`noah_es_connection\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`tenant_id\` varchar(128) NULL,
        \`api_base_url\` varchar(2048) NULL,
        \`app_connection_id\` varchar(128) NULL,
        \`grant_snapshot_ciphertext\` text NULL,
        \`grant_snapshot_fetched_at\` datetime(3) NULL,
        \`operator_status\` varchar(32) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        \`deactivated_at\` datetime(3) NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_noah_es_connection_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_noah_es_connection_org\` (\`org_id\`),
        CONSTRAINT \`FK_noah_es_connection_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`noah_es_authorization_request\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`connection_id\` int NOT NULL,
        \`org_id\` int NOT NULL,
        \`source\` varchar(32) NOT NULL,
        \`token_state\` varchar(32) NOT NULL,
        \`token_hash\` varbinary(32) NULL,
        \`token_expires_at\` datetime(3) NOT NULL,
        \`continue_nonce_hash\` varbinary(32) NULL,
        \`continue_nonce_expires_at\` datetime(3) NULL,
        \`oidc_state_hash\` varbinary(32) NULL,
        \`oidc_state_expires_at\` datetime(3) NULL,
        \`pkce_verifier_ciphertext\` text NULL,
        \`app_portal_url\` varchar(2048) NULL,
        \`superseded_at\` datetime(3) NULL,
        \`opened_at\` datetime(3) NULL,
        \`pending_himsa_at\` datetime(3) NULL,
        \`completed_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_noah_es_auth_req_slug\` (\`slug\`),
        KEY \`IX_noah_es_auth_req_token_hash\` (\`token_hash\`),
        KEY \`IX_noah_es_auth_req_state_hash\` (\`oidc_state_hash\`),
        KEY \`IX_noah_es_auth_req_connection\` (\`connection_id\`),
        CONSTRAINT \`FK_noah_es_auth_req_connection\` FOREIGN KEY (\`connection_id\`) REFERENCES \`noah_es_connection\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_noah_es_auth_req_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`noah_es_authorization_request\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`noah_es_connection\``)
  }
}
