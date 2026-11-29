import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * QVR-176: Per-person feature assignment and per-practice scope for regular Networks
 * (`org.type = 1` and `org.is_practice_group = 0`).
 *
 * - `user_feature_assignment`: one active row per `(user_id, org_id, feature_key)`, enforced
 *   by the STORED generated column `active_slot = IF(revoked_at IS NULL, 1, NULL)`. Revoked rows
 *   stay as history (`revoked_at IS NOT NULL`, `active_slot IS NULL`) and can coexist with a
 *   later re-assignment.
 * - `user_feature_assignment_practice`: selected practices for an assignment when
 *   `all_practices = 0`. Uses a surrogate `id` PK alongside a unique `(assignment_id, practice_org_id)`
 *   index so every table carries a single-column primary key.
 */
export class UserFeatureAssignments1745645100140 implements MigrationInterface {
  name = 'UserFeatureAssignments1745645100140'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`user_feature_assignment\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`user_id\` int NOT NULL,
        \`org_id\` int NOT NULL,
        \`feature_key\` varchar(128) NOT NULL,
        \`all_practices\` tinyint(1) NOT NULL DEFAULT 0,
        \`reason_code\` varchar(32) NOT NULL,
        \`note\` varchar(500) NULL,
        \`granted_by_user_id\` int NULL,
        \`granted_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`granted_via\` varchar(16) NOT NULL DEFAULT 'web',
        \`revoked_at\` datetime(3) NULL,
        \`revoked_by_user_id\` int NULL,
        \`revoked_via\` varchar(16) NULL,
        \`active_slot\` tinyint GENERATED ALWAYS AS (IF(\`revoked_at\` IS NULL, 1, NULL)) STORED,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_user_feature_assignment_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_user_feature_assignment_active\` (\`user_id\`, \`org_id\`, \`feature_key\`, \`active_slot\`),
        KEY \`IX_user_feature_assignment_org_feature\` (\`org_id\`, \`feature_key\`, \`revoked_at\`),
        KEY \`IX_user_feature_assignment_user_org\` (\`user_id\`, \`org_id\`, \`revoked_at\`),
        CONSTRAINT \`FK_user_feature_assignment_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_user_feature_assignment_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_user_feature_assignment_granted_by\` FOREIGN KEY (\`granted_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL,
        CONSTRAINT \`FK_user_feature_assignment_revoked_by\` FOREIGN KEY (\`revoked_by_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`user_feature_assignment_practice\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`assignment_id\` int NOT NULL,
        \`practice_org_id\` int NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_user_feature_assignment_practice_pair\` (\`assignment_id\`, \`practice_org_id\`),
        KEY \`IX_user_feature_assignment_practice_practice\` (\`practice_org_id\`),
        CONSTRAINT \`FK_user_feature_assignment_practice_assignment\` FOREIGN KEY (\`assignment_id\`) REFERENCES \`user_feature_assignment\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_user_feature_assignment_practice_org\` FOREIGN KEY (\`practice_org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `user_feature_assignment_practice`')
    await queryRunner.query('DROP TABLE `user_feature_assignment`')
  }
}
