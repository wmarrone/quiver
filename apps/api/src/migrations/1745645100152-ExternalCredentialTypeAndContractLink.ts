import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * QVR-201: expand-only schema addition on `external_credential`.
 *
 * Adds:
 * - `credential_type` (tinyint unsigned NULL, code from `CREDENTIAL_TYPES` in `@quiver/types`)
 * - `linked_vendor_contract_id` (int NULL, optional FK to `vendor_contract.id`, `ON DELETE RESTRICT`)
 * - `IX_external_credential_linked_contract` (`linked_vendor_contract_id`, `deactivated_at`)
 *
 * No rows are updated, no backfill runs, and `password_ciphertext` is never read or rewritten.
 */
export class ExternalCredentialTypeAndContractLink1745645100152 implements MigrationInterface {
  name = 'ExternalCredentialTypeAndContractLink1745645100152'

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await hasColumn(queryRunner, 'external_credential', 'credential_type'))) {
      await queryRunner.query(
        'ALTER TABLE `external_credential` ADD COLUMN `credential_type` tinyint unsigned NULL AFTER `host_id`',
      )
    }

    if (!(await hasColumn(queryRunner, 'external_credential', 'linked_vendor_contract_id'))) {
      await queryRunner.query(
        'ALTER TABLE `external_credential` ADD COLUMN `linked_vendor_contract_id` int NULL AFTER `credential_type`',
      )
    }

    if (
      !(await hasIndex(
        queryRunner,
        'external_credential',
        'IX_external_credential_linked_contract',
      ))
    ) {
      await queryRunner.query(
        'ALTER TABLE `external_credential` ADD KEY `IX_external_credential_linked_contract` (`linked_vendor_contract_id`, `deactivated_at`)',
      )
    }

    if (
      !(await hasConstraint(
        queryRunner,
        'external_credential',
        'FK_external_credential_linked_contract',
      ))
    ) {
      await queryRunner.query(
        'ALTER TABLE `external_credential` ADD CONSTRAINT `FK_external_credential_linked_contract` FOREIGN KEY (`linked_vendor_contract_id`) REFERENCES `vendor_contract` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE',
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (
      await hasConstraint(
        queryRunner,
        'external_credential',
        'FK_external_credential_linked_contract',
      )
    ) {
      await queryRunner.query(
        'ALTER TABLE `external_credential` DROP FOREIGN KEY `FK_external_credential_linked_contract`',
      )
    }

    if (
      await hasIndex(queryRunner, 'external_credential', 'IX_external_credential_linked_contract')
    ) {
      await queryRunner.query(
        'ALTER TABLE `external_credential` DROP INDEX `IX_external_credential_linked_contract`',
      )
    }

    if (await hasColumn(queryRunner, 'external_credential', 'linked_vendor_contract_id')) {
      await queryRunner.query(
        'ALTER TABLE `external_credential` DROP COLUMN `linked_vendor_contract_id`',
      )
    }

    if (await hasColumn(queryRunner, 'external_credential', 'credential_type')) {
      await queryRunner.query('ALTER TABLE `external_credential` DROP COLUMN `credential_type`')
    }
  }
}

async function hasColumn(
  queryRunner: QueryRunner,
  tableName: string,
  columnName: string,
): Promise<boolean> {
  const rows = (await queryRunner.query(
    `SELECT COUNT(*) AS cnt
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?`,
    [tableName, columnName],
  )) as Array<{ cnt: string | number }>
  return Number(rows[0]?.cnt ?? 0) > 0
}

async function hasIndex(
  queryRunner: QueryRunner,
  tableName: string,
  indexName: string,
): Promise<boolean> {
  const rows = (await queryRunner.query(
    `SELECT COUNT(*) AS cnt
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND INDEX_NAME = ?`,
    [tableName, indexName],
  )) as Array<{ cnt: string | number }>
  return Number(rows[0]?.cnt ?? 0) > 0
}

async function hasConstraint(
  queryRunner: QueryRunner,
  tableName: string,
  constraintName: string,
): Promise<boolean> {
  const rows = (await queryRunner.query(
    `SELECT COUNT(*) AS cnt
       FROM information_schema.TABLE_CONSTRAINTS
      WHERE CONSTRAINT_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND CONSTRAINT_NAME = ?`,
    [tableName, constraintName],
  )) as Array<{ cnt: string | number }>
  return Number(rows[0]?.cnt ?? 0) > 0
}
