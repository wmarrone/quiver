import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Arrow Care visit workspace & counseling state spine (QVR-268).
 *
 * Expand-only table storing visit-scoped counseling section JSON columns with per-section
 * optimistic concurrency versions. Intentionally holds no cached `patient_id` column: tenancy is
 * always verified against the live `cdr_visit` row (BH268R-2).
 */
export class CareVisitWorkspace1745645100145 implements MigrationInterface {
  name = 'CareVisitWorkspace1745645100145'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`care_visit_workspace\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`cdr_visit_id\` bigint NOT NULL,
        \`intake_review\` json NULL,
        \`intake_review_version\` int NOT NULL DEFAULT 0,
        \`ear_check\` json NULL,
        \`ear_check_version\` int NOT NULL DEFAULT 0,
        \`results_outcome\` json NULL,
        \`results_outcome_version\` int NOT NULL DEFAULT 0,
        \`style_selection\` json NULL,
        \`style_selection_version\` int NOT NULL DEFAULT 0,
        \`coverage_presentation\` json NULL,
        \`coverage_presentation_version\` int NOT NULL DEFAULT 0,
        \`baseline_goals\` json NULL,
        \`baseline_goals_version\` int NOT NULL DEFAULT 0,
        \`fit_verification\` json NULL,
        \`fit_verification_version\` int NOT NULL DEFAULT 0,
        \`first_listen\` json NULL,
        \`first_listen_version\` int NOT NULL DEFAULT 0,
        \`updated_by_user_id\` int NULL,
        \`acting_as_user_id\` int NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        \`deactivated_at\` datetime(3) NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_care_visit_workspace_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_care_visit_workspace_org_visit\` (\`org_id\`, \`cdr_visit_id\`),
        KEY \`IDX_care_visit_workspace_org_active\` (\`org_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_care_visit_workspace_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_care_visit_workspace_visit\` FOREIGN KEY (\`cdr_visit_id\`) REFERENCES \`cdr_visit\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_care_visit_workspace_updated_by\` FOREIGN KEY (\`updated_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_care_visit_workspace_acting_as\` FOREIGN KEY (\`acting_as_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `care_visit_workspace`')
  }
}
