import type { MigrationInterface, QueryRunner } from 'typeorm'

export class LocationOpenedOn1745645100027 implements MigrationInterface {
  name = 'LocationOpenedOn1745645100027'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\`
        ADD COLUMN \`opened_on\` date NULL AFTER \`deactivated_at\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\`
        DROP COLUMN \`opened_on\`
    `)
  }
}
