import type { MigrationInterface, QueryRunner } from 'typeorm'
import { CONSENT_PURGE_DB_USER } from '../services/consent/consentPurgeUser'

const IMMUTABLE = [
  'consent_document_version',
  'consent_approval',
  'consent_served',
  'consent_decision',
  'consent_withdrawal',
] as const

function updateTrigger(table: string): string {
  return `CREATE TRIGGER \`${table}_bu\` BEFORE UPDATE ON \`${table}\` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${table} is append-only'`
}

function deleteTrigger(table: string): string {
  return `CREATE TRIGGER \`${table}_bd\` BEFORE DELETE ON \`${table}\` FOR EACH ROW BEGIN IF SUBSTRING_INDEX(SESSION_USER(), '@', 1) <> '${CONSENT_PURGE_DB_USER}' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${table} is append-only'; END IF; END`
}

async function evidenceCount(queryRunner: QueryRunner): Promise<number> {
  let total = 0
  for (const table of IMMUTABLE) {
    const rows: unknown = await queryRunner.query(`SELECT COUNT(*) AS n FROM \`${table}\``)
    const n =
      Array.isArray(rows) && rows[0] != null && typeof rows[0] === 'object' && 'n' in rows[0]
        ? Number(rows[0].n)
        : 0
    total += n
  }
  return total
}

export class ConsentDocuments1745645100130 implements MigrationInterface {
  name = 'ConsentDocuments1745645100130'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`consent_document\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NULL,
        \`org_scope_id\` int GENERATED ALWAYS AS (IFNULL(\`org_id\`, 0)) STORED,
        \`document_key\` varchar(64) NOT NULL,
        \`consent_type\` varchar(32) NOT NULL,
        \`draft_title\` varchar(200) NOT NULL,
        \`draft_summary\` varchar(2000) NOT NULL,
        \`draft_body\` mediumtext NOT NULL,
        \`draft_updated_by_user_id\` int NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_consent_document_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_consent_document_scope_key\` (\`org_scope_id\`, \`document_key\`),
        CONSTRAINT \`FK_consent_document_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_consent_document_editor\` FOREIGN KEY (\`draft_updated_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`consent_approval\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`consent_document_id\` int NOT NULL,
        \`content_hash\` char(64) NOT NULL,
        \`approver_user_id\` int NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_consent_approval_document\` FOREIGN KEY (\`consent_document_id\`) REFERENCES \`consent_document\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_consent_approval_user\` FOREIGN KEY (\`approver_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`consent_document_version\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`consent_document_id\` int NOT NULL,
        \`version_number\` int NOT NULL,
        \`document_key\` varchar(64) NOT NULL,
        \`consent_type\` varchar(32) NOT NULL,
        \`title\` varchar(200) NOT NULL,
        \`summary\` varchar(2000) NOT NULL,
        \`body\` mediumtext NOT NULL,
        \`content_hash\` char(64) NOT NULL,
        \`approval_id\` int NOT NULL,
        \`author_user_id\` int NOT NULL,
        \`published_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_consent_version_doc_number\` (\`consent_document_id\`, \`version_number\`),
        CONSTRAINT \`FK_consent_version_document\` FOREIGN KEY (\`consent_document_id\`) REFERENCES \`consent_document\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_consent_version_approval\` FOREIGN KEY (\`approval_id\`) REFERENCES \`consent_approval\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_consent_version_author\` FOREIGN KEY (\`author_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`consent_served\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`workflow_response_id\` int NOT NULL,
        \`question_id\` varchar(64) NOT NULL,
        \`consent_document_version_id\` int NOT NULL,
        \`content_hash\` char(64) NOT NULL,
        \`served_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        KEY \`IDX_consent_served_response\` (\`workflow_response_id\`, \`question_id\`),
        CONSTRAINT \`FK_consent_served_response\` FOREIGN KEY (\`workflow_response_id\`) REFERENCES \`workflow_response\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_consent_served_version\` FOREIGN KEY (\`consent_document_version_id\`) REFERENCES \`consent_document_version\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`consent_decision\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`workflow_response_id\` int NOT NULL,
        \`question_id\` varchar(64) NOT NULL,
        \`consent_document_version_id\` int NOT NULL,
        \`content_hash\` char(64) NOT NULL,
        \`decision\` varchar(16) NOT NULL,
        \`withdrawable\` tinyint NOT NULL,
        \`ip\` varchar(64) NULL,
        \`user_agent\` varchar(512) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_consent_decision_response_question\` (\`workflow_response_id\`, \`question_id\`),
        CONSTRAINT \`FK_consent_decision_response\` FOREIGN KEY (\`workflow_response_id\`) REFERENCES \`workflow_response\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_consent_decision_version\` FOREIGN KEY (\`consent_document_version_id\`) REFERENCES \`consent_document_version\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`consent_withdrawal\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`consent_decision_id\` int NOT NULL,
        \`actor_user_id\` int NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_consent_withdrawal_decision\` (\`consent_decision_id\`),
        CONSTRAINT \`FK_consent_withdrawal_decision\` FOREIGN KEY (\`consent_decision_id\`) REFERENCES \`consent_decision\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_consent_withdrawal_actor\` FOREIGN KEY (\`actor_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    for (const table of IMMUTABLE) {
      await queryRunner.query(updateTrigger(table))
      await queryRunner.query(deleteTrigger(table))
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const count = await evidenceCount(queryRunner)
    if (count > 0) {
      throw new Error('Refusing to drop consent tables while evidence rows exist')
    }
    for (const table of IMMUTABLE) {
      await queryRunner.query(`DROP TRIGGER IF EXISTS \`${table}_bd\``)
      await queryRunner.query(`DROP TRIGGER IF EXISTS \`${table}_bu\``)
    }
    await queryRunner.query('DROP TABLE `consent_withdrawal`')
    await queryRunner.query('DROP TABLE `consent_decision`')
    await queryRunner.query('DROP TABLE `consent_served`')
    await queryRunner.query('DROP TABLE `consent_document_version`')
    await queryRunner.query('DROP TABLE `consent_approval`')
    await queryRunner.query('DROP TABLE `consent_document`')
  }
}
