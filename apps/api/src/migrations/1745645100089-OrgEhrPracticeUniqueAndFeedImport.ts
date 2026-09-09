import type { MigrationInterface, QueryRunner } from 'typeorm'
import { SUNO_EHR_SYSTEM_CODE } from '../services/cdr/sunoFeed/sunoDeactivatedAtClear'

type DuplicateClaimRow = {
  ehr_system: number
  ehr_practice_id: string
  slugs: string
}

type ClearCountRow = {
  org_id: number
  slug: string
  ehr_practice_id: string | null
  n: string | number
}

/**
 * Unique EHR practice claim, inbound-file importer columns, and one-time
 * Suno `deactivated_at` clear (API `is_active` stamps; feed tombstones stay).
 */
export class OrgEhrPracticeUniqueAndFeedImport1745645100089 implements MigrationInterface {
  name = 'OrgEhrPracticeUniqueAndFeedImport1745645100089'

  public async up(queryRunner: QueryRunner): Promise<void> {
    const duplicates = (await queryRunner.query(`
      SELECT
        ehr_system,
        ehr_practice_id,
        GROUP_CONCAT(slug ORDER BY slug SEPARATOR ',') AS slugs
      FROM \`org\`
      WHERE ehr_system IS NOT NULL
        AND ehr_practice_id IS NOT NULL
        AND ehr_practice_id <> ''
      GROUP BY ehr_system, ehr_practice_id
      HAVING COUNT(*) > 1
    `)) as DuplicateClaimRow[]
    if (duplicates.length > 0) {
      const detail = duplicates
        .map((d) => `ehr_system=${d.ehr_system} practice=${d.ehr_practice_id} slugs=${d.slugs}`)
        .join('; ')
      throw new Error(
        `UQ_org_ehr_system_practice: resolve duplicate EHR practice claims before migrating: ${detail}`,
      )
    }

    await queryRunner.query(`
      CREATE UNIQUE INDEX \`UQ_org_ehr_system_practice\`
        ON \`org\` (\`ehr_system\`, \`ehr_practice_id\`)
    `)

    await queryRunner.query(`
      ALTER TABLE \`cdr_inbound_file\`
        ADD \`import_status\` varchar(16) NULL,
        ADD \`imported_at\` datetime(3) NULL,
        ADD \`applied_row_count\` int unsigned NULL,
        ADD \`deferred_row_count\` int unsigned NULL,
        ADD \`row_error_count\` int unsigned NULL,
        ADD \`import_cursor_row\` int unsigned NULL
    `)

    await queryRunner.query(`
      ALTER TABLE \`cdr_visit\`
        ADD \`outcome\` varchar(64) NULL,
        ADD \`outcome_reason\` varchar(255) NULL,
        ADD \`outcome_notes\` text NULL,
        ADD \`is_opportunity\` tinyint NULL,
        ADD \`companion_present\` tinyint NULL,
        ADD \`hearing_aid_demo_performed\` tinyint NULL,
        ADD \`companion_type\` varchar(64) NULL,
        ADD \`companion_name\` varchar(255) NULL,
        ADD \`patient_feedback_rating\` varchar(32) NULL,
        ADD \`patient_feedback_text\` text NULL,
        ADD \`referral_source_name\` varchar(255) NULL,
        ADD \`sub_referral_source_name\` varchar(255) NULL,
        ADD \`created_by_name\` varchar(255) NULL,
        ADD \`assigned_tags\` text NULL
    `)

    await this.logAndClearDeactivatedAt(queryRunner, 'cdr_patient', 'patients')
    await this.logAndClearDeactivatedAt(queryRunner, 'cdr_visit', 'visits')
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_visit\`
        DROP COLUMN \`assigned_tags\`,
        DROP COLUMN \`created_by_name\`,
        DROP COLUMN \`sub_referral_source_name\`,
        DROP COLUMN \`referral_source_name\`,
        DROP COLUMN \`patient_feedback_text\`,
        DROP COLUMN \`patient_feedback_rating\`,
        DROP COLUMN \`companion_name\`,
        DROP COLUMN \`companion_type\`,
        DROP COLUMN \`hearing_aid_demo_performed\`,
        DROP COLUMN \`companion_present\`,
        DROP COLUMN \`is_opportunity\`,
        DROP COLUMN \`outcome_notes\`,
        DROP COLUMN \`outcome_reason\`,
        DROP COLUMN \`outcome\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_inbound_file\`
        DROP COLUMN \`import_cursor_row\`,
        DROP COLUMN \`row_error_count\`,
        DROP COLUMN \`deferred_row_count\`,
        DROP COLUMN \`applied_row_count\`,
        DROP COLUMN \`imported_at\`,
        DROP COLUMN \`import_status\`
    `)
    await queryRunner.query(`DROP INDEX \`UQ_org_ehr_system_practice\` ON \`org\``)
  }

  private async logAndClearDeactivatedAt(
    queryRunner: QueryRunner,
    table: 'cdr_patient' | 'cdr_visit',
    label: string,
  ): Promise<void> {
    const counts = (await queryRunner.query(
      `
      SELECT o.id AS org_id, o.slug, o.ehr_practice_id, COUNT(*) AS n
      FROM \`${table}\` t
      INNER JOIN \`org\` o ON o.id = t.org_id
      WHERE t.ehr_system = ?
        AND t.deactivated_at IS NOT NULL
        AND t.csv_source_updated_at IS NULL
      GROUP BY o.id, o.slug, o.ehr_practice_id
    `,
      [SUNO_EHR_SYSTEM_CODE],
    )) as ClearCountRow[]
    for (const row of counts) {
      console.log(
        `[migration] suno deactivatedAt clear ${label} org=${row.slug} practice=${row.ehr_practice_id ?? ''} count=${row.n}`,
      )
    }
    await queryRunner.query(
      `
      UPDATE \`${table}\`
      SET deactivated_at = NULL
      WHERE ehr_system = ?
        AND deactivated_at IS NOT NULL
        AND csv_source_updated_at IS NULL
    `,
      [SUNO_EHR_SYSTEM_CODE],
    )
  }
}
