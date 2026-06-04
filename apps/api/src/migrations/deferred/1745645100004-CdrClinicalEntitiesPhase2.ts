import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * CDR phase 2 (remaining): billing tables only — **activated** in
 * `1745645100014-CdrInvoiceAndLineItem`. This deferred migration is a no-op stub.
 */
export class CdrClinicalEntitiesPhase21745645100004 implements MigrationInterface {
  name = 'CdrClinicalEntitiesPhase21745645100004'

  public async up(_queryRunner: QueryRunner): Promise<void> {
    // Billing DDL moved to 1745645100014-CdrInvoiceAndLineItem
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Billing DDL moved to 1745645100014-CdrInvoiceAndLineItem
  }
}
