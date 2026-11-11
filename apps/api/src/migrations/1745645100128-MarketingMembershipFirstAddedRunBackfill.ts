/**
 * @migration-phase: expand
 *
 * QVR-155: set first_added_run_id only when exactly one run shares org, list,
 * and evaluation_at = hit_at, and only where the column is still null.
 * Prod runs this only through the release migration task.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export const MARKETING_MEMBERSHIP_FIRST_ADDED_RUN_BACKFILL_SQL = `
UPDATE \`marketing_support_list_membership\` AS m
SET m.\`first_added_run_id\` = (
  SELECT MIN(r.\`id\`)
  FROM \`marketing_support_list_run\` AS r
  WHERE r.\`org_id\` = m.\`org_id\`
    AND r.\`list_id\` = m.\`list_id\`
    AND r.\`evaluation_at\` = m.\`hit_at\`
)
WHERE m.\`first_added_run_id\` IS NULL
  AND (
    SELECT COUNT(*)
    FROM \`marketing_support_list_run\` AS r
    WHERE r.\`org_id\` = m.\`org_id\`
      AND r.\`list_id\` = m.\`list_id\`
      AND r.\`evaluation_at\` = m.\`hit_at\`
  ) = 1
`

export async function backfillMarketingMembershipFirstAddedRun(
  queryRunner: Pick<QueryRunner, 'query'>,
): Promise<void> {
  await queryRunner.query(MARKETING_MEMBERSHIP_FIRST_ADDED_RUN_BACKFILL_SQL)
}

export class MarketingMembershipFirstAddedRunBackfill1745645100128 implements MigrationInterface {
  name = 'MarketingMembershipFirstAddedRunBackfill1745645100128'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await backfillMarketingMembershipFirstAddedRun(queryRunner)
  }

  public async down(): Promise<void> {
    // The column drop in MarketingMembershipFirstAddedRun removes the values.
  }
}
