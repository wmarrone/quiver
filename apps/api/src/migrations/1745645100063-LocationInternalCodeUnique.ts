/**
 * @migration-contract: location_internal_code_unique
 * Adds UNIQUE (org_id, internal_code) so internalCode can act as the IWMS
 * location import upsert key. MySQL permits multiple NULLs under a unique
 * key, so harvest-created rows without internal_code remain valid.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class LocationInternalCodeUnique1745645100063 implements MigrationInterface {
  name = 'LocationInternalCodeUnique1745645100063'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\`
        ADD UNIQUE KEY \`UQ_location_org_internal_code\` (\`org_id\`, \`internal_code\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\`
        DROP INDEX \`UQ_location_org_internal_code\`
    `)
  }
}
