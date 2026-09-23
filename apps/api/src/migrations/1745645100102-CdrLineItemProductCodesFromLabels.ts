import type { MigrationInterface, QueryRunner } from 'typeorm'
import {
  lineItemSubtypeCodeFillSql,
  lineItemTypeCodeFillSql,
} from '../services/cdr/sunoFeed/lineItemProductCodeFill'

/**
 * Nightly line-item rows stored the vendor label and left type_code /
 * subtype_code null. Fill only null codes whose trimmed label maps. Do not
 * assign updated_at: the column has no ON UPDATE.
 *
 * Commit this before any precompute on the version-2 image. A precompute that
 * runs first stores the zero HAID/FEE slice at computation version 2, and that
 * slice then hits for 36 hours.
 */
export class CdrLineItemProductCodesFromLabels1745645100102 implements MigrationInterface {
  name = 'CdrLineItemProductCodesFromLabels1745645100102'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(lineItemTypeCodeFillSql())
    await queryRunner.query(lineItemSubtypeCodeFillSql())
  }

  public async down(): Promise<void> {
    // A filled HAID cannot be told apart from one another writer stored.
  }
}
