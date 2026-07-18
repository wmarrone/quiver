import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Org-scoped FEE description → TPA fee role mappings for VCP economics. */
export class CdrFeeMapping1745645100039 implements MigrationInterface {
  name = 'CdrFeeMapping1745645100039'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_fee_mapping\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`description\` varchar(255) NOT NULL,
        \`fee_role\` varchar(30) NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_fee_mapping_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_fee_mapping_org_description\` (\`org_id\`, \`description\`),
        CONSTRAINT \`FK_cdr_fee_mapping_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`cdr_fee_mapping\``)
  }
}
