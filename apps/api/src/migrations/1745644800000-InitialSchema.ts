import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Initial identity schema: org, org_relationship, auth_domain, user, location, audit_log.
 * Expand-only: additive DDL only (N-1 contract per Plan 01 §9.2).
 */
export class InitialSchema1745644800000 implements MigrationInterface {
  name = "InitialSchema1745644800000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`org\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`name\` varchar(255) NOT NULL,
        \`type\` tinyint unsigned NOT NULL,
        \`is_hipaa_ce\` tinyint(1) NOT NULL DEFAULT 0,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL,
        \`updated_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_org_slug\` (\`slug\`),
        KEY \`IX_org_type\` (\`type\`),
        KEY \`IX_org_deactivated_at\` (\`deactivated_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`org_relationship\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`source_org_id\` int NOT NULL,
        \`target_org_id\` int NOT NULL,
        \`context\` tinyint unsigned NOT NULL,
        \`is_hipaa_ba\` tinyint(1) NOT NULL DEFAULT 0,
        \`deactivated_at\` datetime(3) NULL,
        \`metadata\` json NULL,
        \`created_at\` datetime(3) NOT NULL,
        \`updated_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_org_rel_source_target_context\` (\`source_org_id\`, \`target_org_id\`, \`context\`),
        UNIQUE KEY \`UQ_org_relationship_slug\` (\`slug\`),
        KEY \`IX_org_rel_source_deactivated\` (\`source_org_id\`, \`deactivated_at\`),
        KEY \`IX_org_rel_target_deactivated\` (\`target_org_id\`, \`deactivated_at\`),
        KEY \`IX_org_rel_context\` (\`context\`),
        CONSTRAINT \`FK_org_rel_source\` FOREIGN KEY (\`source_org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_org_rel_target\` FOREIGN KEY (\`target_org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`auth_domain\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`domain\` varchar(255) NOT NULL,
        \`provider_type\` varchar(30) NOT NULL,
        \`cognito_idp_name\` varchar(255) NULL,
        \`provider_config\` json NOT NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL,
        \`updated_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_auth_domain_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_auth_domain_domain\` (\`domain\`),
        KEY \`IX_auth_domain_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_auth_domain_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`user\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`email\` varchar(255) NOT NULL,
        \`first_name\` varchar(100) NOT NULL,
        \`last_name\` varchar(100) NOT NULL,
        \`org_id\` int NOT NULL,
        \`is_admin\` tinyint(1) NOT NULL DEFAULT 0,
        \`cognito_sub\` varchar(255) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`last_login_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL,
        \`updated_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_user_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_user_email\` (\`email\`),
        UNIQUE KEY \`UQ_user_cognito_sub\` (\`cognito_sub\`),
        KEY \`IX_user_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_user_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`location\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`name\` varchar(255) NOT NULL,
        \`type\` varchar(20) NOT NULL,
        \`address_line1\` varchar(255) NULL,
        \`address_line2\` varchar(255) NULL,
        \`city\` varchar(100) NULL,
        \`state\` varchar(50) NULL,
        \`postal_code\` varchar(20) NULL,
        \`country\` varchar(2) NOT NULL DEFAULT 'US',
        \`phone\` varchar(20) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL,
        \`updated_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_location_slug\` (\`slug\`),
        KEY \`IX_location_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_location_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`audit_log\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`actor_user_id\` int NULL,
        \`actor_org_id\` int NOT NULL,
        \`action\` varchar(50) NOT NULL,
        \`resource_type\` varchar(50) NOT NULL,
        \`resource_id\` int NOT NULL,
        \`details\` json NOT NULL,
        \`ip_address\` varchar(45) NOT NULL,
        \`created_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IX_audit_actor_user_created\` (\`actor_user_id\`, \`created_at\`),
        KEY \`IX_audit_resource_type_id_created\` (\`resource_type\`, \`resource_id\`, \`created_at\`),
        KEY \`IX_audit_actor_org_created\` (\`actor_org_id\`, \`created_at\`),
        CONSTRAINT \`FK_audit_actor_user\` FOREIGN KEY (\`actor_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT \`FK_audit_actor_org\` FOREIGN KEY (\`actor_org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`audit_log\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`location\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`user\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`auth_domain\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`org_relationship\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`org\``);
  }
}
