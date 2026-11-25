import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Presenter sessions record who was being acted as at start (QVR-213 AC-81).
 * The column is nullable: a session started without act-as stores NULL.
 */
export class CarePresenterActingAsUser1745645100138 implements MigrationInterface {
  name = 'CarePresenterActingAsUser1745645100138'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`care_presenter_session\`
        ADD COLUMN \`acting_as_user_id\` int NULL AFTER \`presenter_user_id\`,
        ADD CONSTRAINT \`FK_care_presenter_session_acting_as\`
          FOREIGN KEY (\`acting_as_user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`care_presenter_session\`
        DROP FOREIGN KEY \`FK_care_presenter_session_acting_as\`,
        DROP COLUMN \`acting_as_user_id\`
    `)
  }
}
