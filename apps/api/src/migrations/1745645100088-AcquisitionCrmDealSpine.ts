import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * FEAT-36 increment 001 — acquisition deal spine.
 * Does not seed `acquisition.crm` grants. The flag stays default off.
 */
export class AcquisitionCrmDealSpine1745645100088 implements MigrationInterface {
  name = 'AcquisitionCrmDealSpine1745645100088'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`acquisition_deal\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`codename\` varchar(80) NOT NULL,
        \`legal_name\` varchar(200) NOT NULL,
        \`dba\` varchar(200) NULL,
        \`source_channel\` varchar(200) NULL,
        \`broker_name\` varchar(200) NULL,
        \`broker_company\` varchar(200) NULL,
        \`broker_email\` varchar(255) NULL,
        \`broker_umbrella_nda\` varchar(16) NOT NULL DEFAULT 'unknown',
        \`sourced_by\` varchar(200) NULL,
        \`sourced_on\` date NULL,
        \`owner_name\` varchar(200) NULL,
        \`location_count\` int UNSIGNED NOT NULL DEFAULT 0,
        \`states\` json NOT NULL,
        \`ownership_type\` varchar(200) NULL,
        \`initiation_tag\` varchar(32) NOT NULL,
        \`primary_seller_contact_name\` varchar(200) NULL,
        \`primary_seller_contact_role\` varchar(200) NULL,
        \`primary_seller_contact_email\` varchar(255) NULL,
        \`notes\` text NULL,
        \`nda_coverage\` varchar(32) NOT NULL DEFAULT 'none',
        \`nda_signed\` varchar(8) NOT NULL DEFAULT 'no',
        \`nda_signed_on\` date NULL,
        \`nda_requesting\` tinyint(1) NOT NULL DEFAULT 0,
        \`loi_signed\` varchar(8) NOT NULL DEFAULT 'no',
        \`loi_signed_on\` date NULL,
        \`rofr_disposition\` varchar(16) NOT NULL DEFAULT 'unknown',
        \`stage\` varchar(32) NOT NULL,
        \`status\` varchar(16) NOT NULL,
        \`passed_dead_reason\` varchar(500) NULL,
        \`revisit\` tinyint(1) NOT NULL DEFAULT 0,
        \`stage_changed_at\` datetime(3) NULL,
        \`stage_changed_by_user_id\` int NULL,
        \`name_contact_submitted_at\` datetime(3) NULL,
        \`created_by_user_id\` int NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IX_acquisition_deal_slug\` (\`slug\`),
        KEY \`IX_acquisition_deal_stage_status\` (\`stage\`, \`status\`),
        KEY \`IX_acquisition_deal_org_stage\` (\`org_id\`, \`stage\`, \`status\`),
        CONSTRAINT \`FK_acquisition_deal_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_acquisition_deal_created_by\` FOREIGN KEY (\`created_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_acquisition_deal_stage_changed_by\` FOREIGN KEY (\`stage_changed_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`acquisition_deal_rofr\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`deal_id\` int NOT NULL,
        \`holder\` varchar(200) NOT NULL,
        \`trigger\` varchar(16) NOT NULL,
        \`status\` varchar(32) NOT NULL,
        \`notice_on\` date NULL,
        \`exercise_window_end_on\` date NULL,
        \`close_by_on\` date NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IX_acquisition_deal_rofr_slug\` (\`slug\`),
        KEY \`IX_acquisition_deal_rofr_deal\` (\`deal_id\`),
        CONSTRAINT \`FK_acquisition_deal_rofr_deal\` FOREIGN KEY (\`deal_id\`) REFERENCES \`acquisition_deal\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`acquisition_deal_dd_step\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`deal_id\` int NOT NULL,
        \`title\` varchar(200) NOT NULL,
        \`posture\` varchar(16) NOT NULL,
        \`status\` varchar(16) NOT NULL,
        \`sort_order\` int NOT NULL DEFAULT 0,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IX_acquisition_deal_dd_step_slug\` (\`slug\`),
        KEY \`IX_acquisition_deal_dd_step_deal\` (\`deal_id\`),
        CONSTRAINT \`FK_acquisition_deal_dd_step_deal\` FOREIGN KEY (\`deal_id\`) REFERENCES \`acquisition_deal\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`acquisition_deal_invite\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`deal_id\` int NOT NULL,
        \`token_hash\` char(64) NOT NULL,
        \`revoked_at\` datetime(3) NULL,
        \`revoked_by_user_id\` int NULL,
        \`claimed_at\` datetime(3) NULL,
        \`created_by_user_id\` int NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IX_acquisition_deal_invite_slug\` (\`slug\`),
        UNIQUE KEY \`IX_acquisition_deal_invite_token_hash\` (\`token_hash\`),
        KEY \`IX_acquisition_deal_invite_deal\` (\`deal_id\`, \`revoked_at\`),
        CONSTRAINT \`FK_acquisition_deal_invite_deal\` FOREIGN KEY (\`deal_id\`) REFERENCES \`acquisition_deal\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_acquisition_deal_invite_created_by\` FOREIGN KEY (\`created_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`acquisition_deal_invite\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`acquisition_deal_dd_step\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`acquisition_deal_rofr\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`acquisition_deal\``)
  }
}
