/**
 * Practice-group operating units: composition join tables, and backfill
 * existing practice-group memberships to entire-group so turning on grants
 * does not lock out current Network hats (column default is none).
 *
 * The backfill upgrades every active practice-group membership currently at
 * `none` (0). Before this branch that column was inert on those orgs, so a
 * deliberate `none` cannot be distinguished from the default.
 *
 * `down()` drops the join tables and does not revert the scope backfill.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class OperatingUnitGroupMembers1745645100069 implements MigrationInterface {
  name = 'OperatingUnitGroupMembers1745645100069'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`operating_unit_member_unit\` (
        \`group_unit_id\` int NOT NULL,
        \`leaf_unit_id\` int NOT NULL,
        PRIMARY KEY (\`group_unit_id\`, \`leaf_unit_id\`),
        UNIQUE KEY \`UQ_operating_unit_member_unit_leaf\` (\`leaf_unit_id\`),
        CONSTRAINT \`FK_ou_member_unit_group\` FOREIGN KEY (\`group_unit_id\`) REFERENCES \`operating_unit\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_ou_member_unit_leaf\` FOREIGN KEY (\`leaf_unit_id\`) REFERENCES \`operating_unit\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`operating_unit_member_location\` (
        \`group_unit_id\` int NOT NULL,
        \`location_id\` int NOT NULL,
        PRIMARY KEY (\`group_unit_id\`, \`location_id\`),
        UNIQUE KEY \`UQ_operating_unit_member_location_loc\` (\`location_id\`),
        CONSTRAINT \`FK_ou_member_loc_group\` FOREIGN KEY (\`group_unit_id\`) REFERENCES \`operating_unit\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_ou_member_loc_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      UPDATE \`user_org_membership\` m
      INNER JOIN \`org\` o ON o.id = m.org_id
      SET m.nonclinical_scope = 1
      WHERE m.deactivated_at IS NULL
        AND o.is_practice_group = 1
        AND o.deactivated_at IS NULL
        AND m.nonclinical_scope = 0
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`operating_unit_member_location\``)
    await queryRunner.query(`DROP TABLE \`operating_unit_member_unit\``)
  }
}
