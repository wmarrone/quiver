import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Expand-only child table for QVR-200 rent steps.
 * Timestamp 1745645100152 sits strictly after 1745645100151.
 */
export class VendorContractRentSteps1745645100152 implements MigrationInterface {
  name = 'VendorContractRentSteps1745645100152'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`vendor_contract_rent_steps\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`slug\` varchar(24) NOT NULL,
        \`org_id\` int NOT NULL,
        \`vendor_contract_id\` int NOT NULL,
        \`effective_date\` date NOT NULL,
        \`amount_cents\` bigint NOT NULL,
        \`note\` text NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`active_effective_date\` date GENERATED ALWAYS AS (
          CASE WHEN \`deactivated_at\` IS NULL THEN \`effective_date\` ELSE NULL END
        ) STORED,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_vendor_contract_rent_step_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_vendor_contract_rent_step_active_date\` (\`vendor_contract_id\`, \`active_effective_date\`),
        KEY \`IX_vendor_contract_rent_step_org_active\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_vendor_contract_rent_step_contract_active\` (\`vendor_contract_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_vendor_contract_rent_step_org\`
          FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_vendor_contract_rent_step_contract\`
          FOREIGN KEY (\`vendor_contract_id\`) REFERENCES \`vendor_contract\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `vendor_contract_rent_steps`')
  }
}
