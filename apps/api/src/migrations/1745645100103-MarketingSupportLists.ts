import type { MigrationInterface, QueryRunner } from 'typeorm'

export class MarketingSupportLists1745645100103 implements MigrationInterface {
  name = 'MarketingSupportLists1745645100103'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`marketing_support_list\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`name\` varchar(120) NOT NULL,
        \`description\` varchar(2000) NULL,
        \`status\` varchar(16) NOT NULL,
        \`stream_dedupe\` tinyint(1) NOT NULL DEFAULT 1,
        \`criteria_json\` json NOT NULL,
        \`column_selection_json\` json NOT NULL,
        \`plain_english_cache\` varchar(1000) NULL,
        \`created_by_user_id\` int NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_marketing_support_list_slug\` (\`slug\`),
        KEY \`IX_msl_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_msl_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_msl_created_by\` FOREIGN KEY (\`created_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`marketing_support_list_run\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`list_id\` int NOT NULL,
        \`started_at\` datetime(3) NOT NULL,
        \`finished_at\` datetime(3) NULL,
        \`actor_user_id\` int NULL,
        \`evaluation_at\` datetime(3) NOT NULL,
        \`match_count\` int NOT NULL DEFAULT 0,
        \`new_hit_count\` int NOT NULL DEFAULT 0,
        \`status\` varchar(16) NOT NULL,
        \`error_code\` varchar(64) NULL,
        \`delivery_summary_json\` json NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_marketing_support_list_run_slug\` (\`slug\`),
        KEY \`IX_mslr_org_list\` (\`org_id\`, \`list_id\`),
        CONSTRAINT \`FK_mslr_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_mslr_list\` FOREIGN KEY (\`list_id\`) REFERENCES \`marketing_support_list\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_mslr_actor\` FOREIGN KEY (\`actor_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`marketing_support_list_membership\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`list_id\` int NOT NULL,
        \`patient_id\` int NOT NULL,
        \`triggering_visit_id\` bigint NULL,
        \`triggering_device_id\` int NULL,
        \`trigger_key\` varchar(40) NOT NULL,
        \`hit_at\` datetime(3) NOT NULL,
        \`activated_at\` datetime(3) NULL,
        \`activation_channel\` varchar(16) NULL,
        \`activation_destination_slug\` varchar(24) NULL,
        \`last_run_id\` int NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_marketing_support_list_membership_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_mslm_list_patient_trigger\` (\`list_id\`, \`patient_id\`, \`trigger_key\`),
        KEY \`IX_mslm_org_list\` (\`org_id\`, \`list_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_mslm_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_mslm_list\` FOREIGN KEY (\`list_id\`) REFERENCES \`marketing_support_list\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_mslm_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_mslm_visit\` FOREIGN KEY (\`triggering_visit_id\`) REFERENCES \`cdr_visit\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT \`FK_mslm_device\` FOREIGN KEY (\`triggering_device_id\`) REFERENCES \`cdr_patient_device\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT \`FK_mslm_run\` FOREIGN KEY (\`last_run_id\`) REFERENCES \`marketing_support_list_run\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`marketing_support_list_membership\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`marketing_support_list_run\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`marketing_support_list\``)
  }
}
