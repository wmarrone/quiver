/**
 * Adds network-scope applies-to-practices join tables for vendor contracts and
 * ops licenses. Both cascade on parent delete and on practice org delete so
 * coverage rows clean up when a practice leaves the portfolio (soft-delete of
 * the portfolio edge does not remove the org row; org hard-delete / CASCADE
 * covers the rare case).
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class OpsNetworkScopeAppliesToPractices1745645100052 implements MigrationInterface {
  name = 'OpsNetworkScopeAppliesToPractices1745645100052'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`vendor_contract_practice\` (
        \`vendor_contract_id\` int NOT NULL,
        \`practice_org_id\` int NOT NULL,
        PRIMARY KEY (\`vendor_contract_id\`, \`practice_org_id\`),
        KEY \`IX_vendor_contract_practice_org\` (\`practice_org_id\`),
        CONSTRAINT \`FK_vendor_contract_practice_contract\` FOREIGN KEY (\`vendor_contract_id\`) REFERENCES \`vendor_contract\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_vendor_contract_practice_org\` FOREIGN KEY (\`practice_org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`ops_license_practice\` (
        \`ops_license_id\` int NOT NULL,
        \`practice_org_id\` int NOT NULL,
        PRIMARY KEY (\`ops_license_id\`, \`practice_org_id\`),
        KEY \`IX_ops_license_practice_org\` (\`practice_org_id\`),
        CONSTRAINT \`FK_ops_license_practice_license\` FOREIGN KEY (\`ops_license_id\`) REFERENCES \`ops_license\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_ops_license_practice_org\` FOREIGN KEY (\`practice_org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`ops_license_practice\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`vendor_contract_practice\``)
  }
}
