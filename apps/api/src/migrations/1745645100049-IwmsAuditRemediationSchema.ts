/**
 * @migration-contract: iwms_audit_remediation
 * @migration-phase: contract
 * Corrective: join-table location FKs CASCADE → RESTRICT; drop duplicate
 * `location.ehr_updated_at` / `ehr_created_at` (canonical on `location_ehr_link`).
 * The `DROP COLUMN` is intentional contract-phase DDL — these columns are
 * redundant now that the canonical values live on `location_ehr_link`.
 *
 * Note: MySQL rejects CHECK constraints on columns that participate in FK
 * referential actions (errno 3823), so scope ↔ location_id consistency stays
 * enforced in the application layer only.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class IwmsAuditRemediationSchema1745645100049 implements MigrationInterface {
  name = 'IwmsAuditRemediationSchema1745645100049'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`equipment_location\`
        DROP FOREIGN KEY \`FK_equipment_location_location\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`equipment_location\`
        ADD CONSTRAINT \`FK_equipment_location_location\`
        FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`)
        ON DELETE RESTRICT ON UPDATE CASCADE
    `)

    await queryRunner.query(`
      ALTER TABLE \`vendor_contract_location\`
        DROP FOREIGN KEY \`FK_vendor_contract_location_location\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`vendor_contract_location\`
        ADD CONSTRAINT \`FK_vendor_contract_location_location\`
        FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`)
        ON DELETE RESTRICT ON UPDATE CASCADE
    `)

    await queryRunner.query(`
      ALTER TABLE \`ops_license_location\`
        DROP FOREIGN KEY \`FK_ops_license_location_location\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`ops_license_location\`
        ADD CONSTRAINT \`FK_ops_license_location_location\`
        FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`)
        ON DELETE RESTRICT ON UPDATE CASCADE
    `)

    await queryRunner.query(`
      ALTER TABLE \`location\`
        DROP COLUMN \`ehr_updated_at\`,
        DROP COLUMN \`ehr_created_at\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\`
        ADD COLUMN \`ehr_updated_at\` datetime(3) NULL AFTER \`phone\`,
        ADD COLUMN \`ehr_created_at\` datetime(3) NULL AFTER \`ehr_updated_at\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`ops_license_location\`
        DROP FOREIGN KEY \`FK_ops_license_location_location\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`ops_license_location\`
        ADD CONSTRAINT \`FK_ops_license_location_location\`
        FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`)
        ON DELETE CASCADE ON UPDATE CASCADE
    `)

    await queryRunner.query(`
      ALTER TABLE \`vendor_contract_location\`
        DROP FOREIGN KEY \`FK_vendor_contract_location_location\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`vendor_contract_location\`
        ADD CONSTRAINT \`FK_vendor_contract_location_location\`
        FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`)
        ON DELETE CASCADE ON UPDATE CASCADE
    `)

    await queryRunner.query(`
      ALTER TABLE \`equipment_location\`
        DROP FOREIGN KEY \`FK_equipment_location_location\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`equipment_location\`
        ADD CONSTRAINT \`FK_equipment_location_location\`
        FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`)
        ON DELETE CASCADE ON UPDATE CASCADE
    `)
  }
}
