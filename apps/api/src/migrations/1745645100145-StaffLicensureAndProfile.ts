import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * QVR-152: Provider state licensure (`staff_license`) and thin 1:1 person profile
 * (`staff_profile` carrying `npi_number`).
 *
 * - `staff_profile.npi_number` is `varchar(10) NULL` with NO unique index (sanitize
 *   length gate + prevents cross-org enumeration).
 * - `staff_license` enforces at most one active license per `(user_id, state, license_type)`
 *   via a `STORED` generated `active_slot = IF(deactivated_at IS NULL, 1, NULL)` column
 *   paired with `UNIQUE KEY (user_id, state, license_type, active_slot)` (no scrubbed
 *   column is in any unique key). Deactivated rows carry `active_slot = NULL` and never
 *   block re-creating the same state + type.
 */
export class StaffLicensureAndProfile1745645100145 implements MigrationInterface {
  name = 'StaffLicensureAndProfile1745645100145'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`staff_profile\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`user_id\` int NOT NULL,
        \`npi_number\` varchar(10) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_staff_profile_user_id\` (\`user_id\`),
        CONSTRAINT \`FK_staff_profile_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`staff_license\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`user_id\` int NOT NULL,
        \`state\` varchar(2) NOT NULL,
        \`license_type\` tinyint unsigned NOT NULL,
        \`license_number\` varchar(100) NOT NULL,
        \`issuing_authority\` varchar(255) NULL,
        \`issued_on\` date NULL,
        \`expires_on\` date NULL,
        \`renews_on\` date NULL,
        \`status\` tinyint unsigned NOT NULL,
        \`notes\` text NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`active_slot\` tinyint GENERATED ALWAYS AS (IF(\`deactivated_at\` IS NULL, 1, NULL)) STORED,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_staff_license_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_staff_license_active_person_state_type\` (\`user_id\`, \`state\`, \`license_type\`, \`active_slot\`),
        KEY \`IX_staff_license_user_active\` (\`user_id\`, \`deactivated_at\`),
        KEY \`IX_staff_license_dates\` (\`deactivated_at\`, \`expires_on\`, \`renews_on\`),
        KEY \`IX_staff_license_state_active\` (\`state\`, \`deactivated_at\`),
        CONSTRAINT \`FK_staff_license_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `staff_license`')
    await queryRunner.query('DROP TABLE `staff_profile`')
  }
}
