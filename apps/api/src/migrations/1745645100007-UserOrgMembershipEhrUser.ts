import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Link Quiver org membership to a harvested `cdr_ehr_user` row (vendor staff identity).
 */
export class UserOrgMembershipEhrUser1745645100007 implements MigrationInterface {
  name = 'UserOrgMembershipEhrUser1745645100007'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`user_org_membership\`
        ADD COLUMN \`cdr_ehr_user_id\` int NULL AFTER \`is_provider\`,
        ADD KEY \`IX_user_org_membership_cdr_ehr_user\` (\`org_id\`, \`cdr_ehr_user_id\`),
        ADD CONSTRAINT \`FK_user_org_membership_cdr_ehr_user\` FOREIGN KEY (\`cdr_ehr_user_id\`) REFERENCES \`cdr_ehr_user\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`user_org_membership\`
        DROP FOREIGN KEY \`FK_user_org_membership_cdr_ehr_user\`,
        DROP INDEX \`IX_user_org_membership_cdr_ehr_user\`,
        DROP COLUMN \`cdr_ehr_user_id\`
    `)
  }
}
