/**
 * Retire the acquisitions product suite (`acquisitions.summary`,
 * `acquisitions.pnl-summary`, `acquisitions.parameters`).
 *
 * Deletes type-template defaults and per-org grants. The catalog no longer
 * lists these keys, so leftover rows would only surface on a platform-admin
 * read-modify-write of the full Feature Access grid.
 *
 * Does not rewrite historical seed/freeze migrations.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

const RETIRED_FEATURE_KEYS = [
  'acquisitions.summary',
  'acquisitions.pnl-summary',
  'acquisitions.parameters',
] as const

export class RetireAcquisitionsFeatures1745645100072 implements MigrationInterface {
  name = 'RetireAcquisitionsFeatures1745645100072'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const featureKey of RETIRED_FEATURE_KEYS) {
      await queryRunner.query(`DELETE FROM \`org_feature_grant\` WHERE \`feature_key\` = ?`, [
        featureKey,
      ])
      await queryRunner.query(`DELETE FROM \`feature_default\` WHERE \`feature_key\` = ?`, [
        featureKey,
      ])
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Catalog no longer lists these keys. `down()` cannot restore grants without
    // reintroducing unknown feature keys into live Feature Access writes.
  }
}
