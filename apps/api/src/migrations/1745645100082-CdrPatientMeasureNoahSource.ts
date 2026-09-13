/**
 * Persist which NOAH source last won the measure row so harvest cannot
 * silently thin a KB-uploaded blob (Phase 1b). Rank lives in code
 * (`noahMeasureSourceRank`); this column is the source key.
 *
 * Backfill uses the *current* capture only. Thinned UUID rows — KB
 * content-dedup adopted a Suno UUID, then harvest Object.assign-ed a
 * thin blob — have a Suno current capture and stay `suno_api` on
 * purpose. Stamping those `noah_kb_export` from history would lock the
 * thin blob at KB rank and make a later KB re-import same-rank instead
 * of a higher-rank win. Restore for those rows is operator KB re-import.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CdrPatientMeasureNoahSource1745645100082 implements MigrationInterface {
  name = 'CdrPatientMeasureNoahSource1745645100082'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_measure\`
        ADD COLUMN \`noah_source\` varchar(32) NOT NULL DEFAULT 'suno_api'
        AFTER \`source_capture_id\`
    `)

    await queryRunner.query(`
      UPDATE \`cdr_patient_measure\`
      SET \`noah_source\` = 'noah_kb_export'
      WHERE \`ehr_id\` LIKE 'noah-kb:%'
    `)

    await queryRunner.query(`
      UPDATE \`cdr_patient_measure\` m
      INNER JOIN \`cdr_source_capture\` c ON c.id = m.source_capture_id
      SET m.noah_source = 'noah_kb_export'
      WHERE m.ehr_id NOT LIKE 'noah-kb:%'
        AND JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.sourceUsed')) = 'noah_kb_export'
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_measure\`
        DROP COLUMN \`noah_source\`
    `)
  }
}
