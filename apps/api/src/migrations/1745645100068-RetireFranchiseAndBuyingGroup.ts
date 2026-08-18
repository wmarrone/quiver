/**
 * Retire franchise / buying-group vocabularies:
 *   org type 4 = buying_group, 6 = franchisor  → remap leftover orgs to Network (1)
 *   context 1 = franchise, 3 = buying_group    → soft-delete those relationship rows
 *
 * Codes 4 and 6 stay unused (must not be reused). Historical seed migrations are
 * left as-is; this migration deletes the feature_default rows they inserted.
 *
 * Leftover orgs become Network so list/edit/feature-defaults work. Remaining
 * portfolio / holding / support_service / stakeholder edges are kept and become
 * valid Network pairings where the other side already allowed it.
 *
 * No audit_log rows: actor_org_id is required and RELATIONSHIP_DELETED / ORG_UPDATED
 * mean an operator principal. typeorm_migrations is the record for this retirement.
 * `down()` is a no-op — retired vocabularies are not re-seeded. Compliance
 * sign-off is still required before this ships to a shared environment.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class RetireFranchiseAndBuyingGroup1745645100068 implements MigrationInterface {
  name = 'RetireFranchiseAndBuyingGroup1745645100068'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM \`feature_default\` WHERE \`org_type\` IN (4, 6)`)
    await queryRunner.query(
      `UPDATE \`org_relationship\` SET \`deactivated_at\` = CURRENT_TIMESTAMP(3), \`updated_at\` = CURRENT_TIMESTAMP(3) WHERE \`context\` IN (1, 3) AND \`deactivated_at\` IS NULL`,
    )
    await queryRunner.query(
      `UPDATE \`org\` SET \`type\` = 1, \`updated_at\` = CURRENT_TIMESTAMP(3) WHERE \`type\` IN (4, 6)`,
    )
    await queryRunner.query(
      `UPDATE \`org\` SET \`is_hipaa_ce\` = 1, \`updated_at\` = CURRENT_TIMESTAMP(3) WHERE \`is_practice_group\` = 1 AND \`is_hipaa_ce\` = 0`,
    )
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Retired vocabularies are not re-seeded.
  }
}
