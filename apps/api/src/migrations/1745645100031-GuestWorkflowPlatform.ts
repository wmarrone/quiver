import type { MigrationInterface, QueryRunner } from 'typeorm'
import { STUB_WORKFLOW_DEFINITION_SLUGS } from '@quiver/types'

const STUB_SCHEMA = JSON.stringify({ version: 1, fields: [] })

/**
 * INFRA-40 guest workflow platform: entities, audit_log.actor_grant_id, stub definitions.
 *
 * MySQL DDL auto-commits and is not rolled back with the surrounding transaction,
 * so every step here is written to be idempotent. That way a re-run after a
 * mid-migration failure (which can leave partial, already-committed DDL behind)
 * picks up cleanly instead of erroring on objects that already exist.
 */
export class GuestWorkflowPlatform1745645100031 implements MigrationInterface {
  name = 'GuestWorkflowPlatform1745645100031'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`workflow_definition\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`version\` int NOT NULL,
        \`title\` varchar(255) NOT NULL,
        \`schema\` json NOT NULL,
        \`is_phi\` tinyint(1) NOT NULL DEFAULT 0,
        \`status\` varchar(20) NOT NULL DEFAULT 'published',
        \`owner_org_id\` int NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IX_workflow_definition_slug_version\` (\`slug\`, \`version\`),
        KEY \`IX_workflow_definition_status\` (\`status\`),
        CONSTRAINT \`FK_workflow_definition_owner_org\` FOREIGN KEY (\`owner_org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`workflow_assignment\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`owner_org_id\` int NOT NULL,
        \`created_by_user_id\` int NOT NULL,
        \`created_in_org_id\` int NOT NULL,
        \`recipient_name\` varchar(255) NOT NULL,
        \`recipient_email\` varchar(255) NULL,
        \`recipient_phone\` varchar(20) NULL,
        \`subject_patient_id\` int NULL,
        \`delivery_method\` varchar(20) NOT NULL DEFAULT 'email',
        \`verification_policy\` varchar(30) NOT NULL DEFAULT 'none',
        \`status\` varchar(20) NOT NULL DEFAULT 'draft',
        \`expires_at\` datetime(3) NOT NULL,
        \`completed_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IX_workflow_assignment_slug\` (\`slug\`),
        KEY \`IX_workflow_assignment_owner_org\` (\`owner_org_id\`, \`deactivated_at\`),
        KEY \`IX_workflow_assignment_status\` (\`status\`),
        CONSTRAINT \`FK_workflow_assignment_owner_org\` FOREIGN KEY (\`owner_org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_workflow_assignment_created_by\` FOREIGN KEY (\`created_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_workflow_assignment_created_in_org\` FOREIGN KEY (\`created_in_org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_workflow_assignment_subject_patient\` FOREIGN KEY (\`subject_patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`workflow_assignment_item\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`workflow_assignment_id\` int NOT NULL,
        \`workflow_definition_id\` int NOT NULL,
        \`definition_version\` int NOT NULL,
        \`sequence\` int NOT NULL DEFAULT 0,
        \`is_required\` tinyint(1) NOT NULL DEFAULT 1,
        \`prerequisite_item_id\` int NULL,
        \`status\` varchar(20) NOT NULL DEFAULT 'pending',
        \`completed_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        KEY \`IX_workflow_assignment_item_assignment\` (\`workflow_assignment_id\`),
        CONSTRAINT \`FK_workflow_assignment_item_assignment\` FOREIGN KEY (\`workflow_assignment_id\`) REFERENCES \`workflow_assignment\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_workflow_assignment_item_definition\` FOREIGN KEY (\`workflow_definition_id\`) REFERENCES \`workflow_definition\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_workflow_assignment_item_prerequisite\` FOREIGN KEY (\`prerequisite_item_id\`) REFERENCES \`workflow_assignment_item\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`workflow_response\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`workflow_assignment_item_id\` int NOT NULL,
        \`answers\` json NOT NULL,
        \`status\` varchar(20) NOT NULL DEFAULT 'in_progress',
        \`submitted_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_workflow_response_item\` (\`workflow_assignment_item_id\`),
        CONSTRAINT \`FK_workflow_response_item\` FOREIGN KEY (\`workflow_assignment_item_id\`) REFERENCES \`workflow_assignment_item\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`workflow_access_grant\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`workflow_assignment_id\` int NOT NULL,
        \`grant_type\` varchar(20) NOT NULL,
        \`token_hash\` char(64) NOT NULL,
        \`issued_by_user_id\` int NOT NULL,
        \`verification_required\` tinyint(1) NOT NULL DEFAULT 0,
        \`max_uses\` int NOT NULL DEFAULT 50,
        \`use_count\` int NOT NULL DEFAULT 0,
        \`expires_at\` datetime(3) NOT NULL,
        \`revoked_at\` datetime(3) NULL,
        \`last_used_at\` datetime(3) NULL,
        \`last_used_ip\` varchar(45) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IX_workflow_access_grant_token_hash\` (\`token_hash\`),
        KEY \`IX_workflow_access_grant_assignment\` (\`workflow_assignment_id\`),
        KEY \`IX_workflow_access_grant_expires\` (\`expires_at\`),
        CONSTRAINT \`FK_workflow_access_grant_assignment\` FOREIGN KEY (\`workflow_assignment_id\`) REFERENCES \`workflow_assignment\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_workflow_access_grant_issued_by\` FOREIGN KEY (\`issued_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`guest_verification_attempt\` (
        \`id\` char(36) NOT NULL,
        \`grant_id\` int NOT NULL,
        \`workflow_assignment_id\` int NOT NULL,
        \`mode\` varchar(20) NOT NULL,
        \`secret_hash\` char(64) NOT NULL,
        \`attempt_count\` int NOT NULL DEFAULT 0,
        \`expires_at\` datetime(3) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        KEY \`IX_guest_verification_attempt_expires\` (\`expires_at\`),
        KEY \`IX_guest_verification_attempt_grant\` (\`grant_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    if (!(await this.columnExists(queryRunner, 'audit_log', 'actor_grant_id'))) {
      await queryRunner.query(
        `ALTER TABLE \`audit_log\` ADD COLUMN \`actor_grant_id\` int NULL AFTER \`acting_as_user_id\``,
      )
    }
    if (!(await this.constraintExists(queryRunner, 'audit_log', 'FK_audit_log_actor_grant'))) {
      await queryRunner.query(
        `ALTER TABLE \`audit_log\`
           ADD CONSTRAINT \`FK_audit_log_actor_grant\` FOREIGN KEY (\`actor_grant_id\`) REFERENCES \`workflow_access_grant\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE`,
      )
    }

    await this.seedStubDefinition(
      queryRunner,
      STUB_WORKFLOW_DEFINITION_SLUGS.consulting,
      'Stub Consulting Questionnaire',
      false,
    )
    await this.seedStubDefinition(
      queryRunner,
      STUB_WORKFLOW_DEFINITION_SLUGS.intake,
      'Stub Patient Intake',
      true,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await this.constraintExists(queryRunner, 'audit_log', 'FK_audit_log_actor_grant')) {
      await queryRunner.query(
        `ALTER TABLE \`audit_log\` DROP FOREIGN KEY \`FK_audit_log_actor_grant\``,
      )
    }
    if (await this.columnExists(queryRunner, 'audit_log', 'actor_grant_id')) {
      await queryRunner.query(`ALTER TABLE \`audit_log\` DROP COLUMN \`actor_grant_id\``)
    }
    await queryRunner.query(`DROP TABLE IF EXISTS \`guest_verification_attempt\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`workflow_access_grant\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`workflow_response\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`workflow_assignment_item\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`workflow_assignment\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`workflow_definition\``)
  }

  private async columnExists(
    queryRunner: QueryRunner,
    table: string,
    column: string,
  ): Promise<boolean> {
    const rows = await queryRunner.query(
      `SELECT 1 FROM \`INFORMATION_SCHEMA\`.\`COLUMNS\`
         WHERE \`TABLE_SCHEMA\` = DATABASE() AND \`TABLE_NAME\` = ? AND \`COLUMN_NAME\` = ?`,
      [table, column],
    )
    return rows.length > 0
  }

  private async constraintExists(
    queryRunner: QueryRunner,
    table: string,
    constraint: string,
  ): Promise<boolean> {
    const rows = await queryRunner.query(
      `SELECT 1 FROM \`INFORMATION_SCHEMA\`.\`TABLE_CONSTRAINTS\`
         WHERE \`TABLE_SCHEMA\` = DATABASE() AND \`TABLE_NAME\` = ? AND \`CONSTRAINT_NAME\` = ?`,
      [table, constraint],
    )
    return rows.length > 0
  }

  private async seedStubDefinition(
    queryRunner: QueryRunner,
    slug: string,
    title: string,
    isPhi: boolean,
  ): Promise<void> {
    const existing = await queryRunner.query(
      `SELECT \`id\` FROM \`workflow_definition\` WHERE \`slug\` = ? AND \`version\` = 1`,
      [slug],
    )
    if (existing.length > 0) return
    await queryRunner.query(
      `INSERT INTO \`workflow_definition\` (\`slug\`, \`version\`, \`title\`, \`schema\`, \`is_phi\`, \`status\`, \`owner_org_id\`, \`created_at\`, \`updated_at\`)
       VALUES (?, 1, ?, ?, ?, 'published', NULL, NOW(3), NOW(3))`,
      [slug, title, STUB_SCHEMA, isPhi ? 1 : 0],
    )
  }
}
