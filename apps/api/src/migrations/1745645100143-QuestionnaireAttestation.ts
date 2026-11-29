import type { MigrationInterface, QueryRunner } from 'typeorm'
import { CONSENT_PURGE_DB_USER } from '../services/consent/consentPurgeUser'

const ATTESTATION = 'questionnaire_attestation'
const REVIEW = 'attestation_review'

function updateTrigger(table: string): string {
  return `CREATE TRIGGER \`${table}_bu\` BEFORE UPDATE ON \`${table}\` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${table} is append-only'`
}

function deleteTrigger(table: string): string {
  return `CREATE TRIGGER \`${table}_bd\` BEFORE DELETE ON \`${table}\` FOR EACH ROW BEGIN IF SUBSTRING_INDEX(SESSION_USER(), '@', 1) <> '${CONSENT_PURGE_DB_USER}' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${table} is append-only'; END IF; END`
}

async function rowCount(queryRunner: QueryRunner, table: string): Promise<number> {
  const rows: unknown = await queryRunner.query(`SELECT COUNT(*) AS n FROM \`${table}\``)
  if (!Array.isArray(rows) || rows[0] == null || typeof rows[0] !== 'object' || !('n' in rows[0])) {
    throw new Error('Unable to count attestation rows')
  }
  return Number(rows[0].n)
}

export class QuestionnaireAttestation1745645100143 implements MigrationInterface {
  name = 'QuestionnaireAttestation1745645100143'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`${ATTESTATION}\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`workflow_response_id\` int NOT NULL,
        \`question_id\` varchar(64) NOT NULL,
        \`kind\` varchar(16) NOT NULL,
        \`typed_name\` varchar(200) NULL,
        \`name_edited\` tinyint NOT NULL,
        \`is_proxy\` tinyint NOT NULL,
        \`proxy_relationship\` varchar(40) NULL,
        \`proxy_authority\` varchar(40) NULL,
        \`proxy_authority_description\` varchar(4000) NULL,
        \`attested_at\` datetime(3) NOT NULL,
        \`age_reference_date\` date NULL,
        \`definition_version\` int NOT NULL,
        \`consent_versions\` json NOT NULL,
        \`answers_hash\` char(64) NOT NULL,
        \`signer_hash\` char(64) NOT NULL,
        \`statement_version\` varchar(16) NOT NULL,
        \`delivery_app\` varchar(16) NULL,
        \`is_kiosk\` tinyint NOT NULL,
        \`ip\` varchar(64) NULL,
        \`device_class\` varchar(32) NOT NULL,
        \`user_agent\` varchar(512) NULL,
        \`guest_grant_id\` int NOT NULL,
        \`verification_method\` varchar(32) NOT NULL,
        \`verified_at\` datetime(3) NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_questionnaire_attestation_slug\` (\`slug\`),
        KEY \`IDX_questionnaire_attestation_response\` (\`workflow_response_id\`, \`question_id\`),
        CONSTRAINT \`FK_questionnaire_attestation_response\` FOREIGN KEY (\`workflow_response_id\`) REFERENCES \`workflow_response\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_questionnaire_attestation_grant\` FOREIGN KEY (\`guest_grant_id\`) REFERENCES \`workflow_access_grant\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`${REVIEW}\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`workflow_response_id\` int NOT NULL,
        \`question_id\` varchar(64) NOT NULL,
        \`document_key\` varchar(64) NULL,
        \`document_key_scope\` varchar(64) GENERATED ALWAYS AS (IFNULL(\`document_key\`, '')) STORED,
        \`reason\` varchar(32) NOT NULL,
        \`status\` varchar(16) NOT NULL,
        \`resolved_by_user_id\` int NULL,
        \`resolved_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_attestation_review_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_attestation_review_item\` (\`workflow_response_id\`, \`question_id\`, \`reason\`, \`document_key_scope\`),
        CONSTRAINT \`FK_attestation_review_response\` FOREIGN KEY (\`workflow_response_id\`) REFERENCES \`workflow_response\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_attestation_review_user\` FOREIGN KEY (\`resolved_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(updateTrigger(ATTESTATION))
    await queryRunner.query(deleteTrigger(ATTESTATION))
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const count = (await rowCount(queryRunner, ATTESTATION)) + (await rowCount(queryRunner, REVIEW))
    if (count > 0) {
      throw new Error('Refusing to drop attestation tables while evidence rows exist')
    }
    await queryRunner.query(`DROP TRIGGER IF EXISTS \`${ATTESTATION}_bd\``)
    await queryRunner.query(`DROP TRIGGER IF EXISTS \`${ATTESTATION}_bu\``)
    await queryRunner.query(`DROP TABLE \`${REVIEW}\``)
    await queryRunner.query(`DROP TABLE \`${ATTESTATION}\``)
  }
}
