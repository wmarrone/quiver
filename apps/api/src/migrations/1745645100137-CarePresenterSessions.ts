import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Arrow Care presenter mode (QVR-213): the visit-level shown-screens record.
 *
 * - `care_presenter_session`: one signed-in provider presenting to one patient. No patient name,
 *   date of birth, or screen content is stored; the label shown on the wall is read live from
 *   `cdr_patient` when a session starts or resumes.
 * - `care_presenter_screen_shown`: which screen was live, in order, with times and readiness.
 *
 * `active_presenter_user_id` is NULL once a session ends, so the unique key on (org, user) allows
 * exactly one open session per user per org (AC-51) and lets many ended sessions coexist. The key
 * is per org so a session left open in one org cannot lock the user out of another; the service
 * also finalizes the user's stale sessions in every org whenever they act.
 */
export class CarePresenterSessions1745645100137 implements MigrationInterface {
  name = 'CarePresenterSessions1745645100137'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`care_presenter_session\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`patient_id\` int NOT NULL,
        \`visit_id\` bigint NOT NULL,
        \`presenter_user_id\` int NOT NULL,
        \`started_at\` datetime(3) NOT NULL,
        \`last_seen_at\` datetime(3) NOT NULL,
        \`suspended_at\` datetime(3) NULL,
        \`ended_at\` datetime(3) NULL,
        \`end_reason\` varchar(32) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`active_presenter_user_id\` int GENERATED ALWAYS AS (IF(\`ended_at\` IS NULL, \`presenter_user_id\`, NULL)) STORED,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_care_presenter_session_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_care_presenter_session_one_active\` (\`org_id\`, \`active_presenter_user_id\`),
        KEY \`IX_care_presenter_session_org_patient\` (\`org_id\`, \`patient_id\`, \`started_at\`),
        KEY \`IX_care_presenter_session_org_open\` (\`org_id\`, \`ended_at\`),
        CONSTRAINT \`FK_care_presenter_session_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_care_presenter_session_patient\` FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_care_presenter_session_visit\` FOREIGN KEY (\`visit_id\`) REFERENCES \`cdr_visit\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_care_presenter_session_user\` FOREIGN KEY (\`presenter_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`care_presenter_screen_shown\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`session_id\` int NOT NULL,
        \`org_id\` int NOT NULL,
        \`visit_id\` bigint NOT NULL,
        \`seq\` int NOT NULL,
        \`screen_key\` varchar(64) NOT NULL,
        \`is_test_screen\` tinyint(1) NOT NULL DEFAULT 0,
        \`readiness\` varchar(16) NOT NULL,
        \`shown_at\` datetime(3) NOT NULL,
        \`hidden_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_care_presenter_screen_shown_seq\` (\`session_id\`, \`seq\`),
        KEY \`IX_care_presenter_screen_shown_org_visit\` (\`org_id\`, \`visit_id\`),
        CONSTRAINT \`FK_care_presenter_screen_shown_session\` FOREIGN KEY (\`session_id\`) REFERENCES \`care_presenter_session\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_care_presenter_screen_shown_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_care_presenter_screen_shown_visit\` FOREIGN KEY (\`visit_id\`) REFERENCES \`cdr_visit\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `care_presenter_screen_shown`')
    await queryRunner.query('DROP TABLE `care_presenter_session`')
  }
}
