/**
 * @migration-contract: contact_multipart_name
 * @migration-phase: contract
 * Replaces contact.name with multipart name fields (prefix, first_name, last_name, suffix).
 * No backfill — existing rows are treated as disposable local/dev data. The
 * `DROP COLUMN \`name\`` is intentional contract-phase DDL: the app no longer
 * reads or writes the legacy single-field name.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class ContactMultipartName1745645100048 implements MigrationInterface {
  name = 'ContactMultipartName1745645100048'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`contact\`
        ADD COLUMN \`prefix\` varchar(50) NULL AFTER \`org_id\`,
        ADD COLUMN \`first_name\` varchar(120) NOT NULL DEFAULT '' AFTER \`prefix\`,
        ADD COLUMN \`last_name\` varchar(120) NOT NULL DEFAULT '' AFTER \`first_name\`,
        ADD COLUMN \`suffix\` varchar(50) NULL AFTER \`last_name\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`contact\`
        DROP COLUMN \`name\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`contact\`
        ALTER COLUMN \`first_name\` DROP DEFAULT,
        ALTER COLUMN \`last_name\` DROP DEFAULT
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`contact\`
        ADD COLUMN \`name\` varchar(255) NOT NULL DEFAULT '' AFTER \`org_id\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`contact\`
        DROP COLUMN \`prefix\`,
        DROP COLUMN \`first_name\`,
        DROP COLUMN \`last_name\`,
        DROP COLUMN \`suffix\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`contact\`
        ALTER COLUMN \`name\` DROP DEFAULT
    `)
  }
}
