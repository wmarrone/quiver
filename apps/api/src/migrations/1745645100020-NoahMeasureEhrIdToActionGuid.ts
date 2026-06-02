import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Rewrite legacy numeric Suno row ehr_ids to canonical Noah action_id UUIDs.
 * Captures without action_id in raw_payload are left unchanged.
 *
 * JSON_UNQUOTE results use utf8mb4_general_ci by default in MySQL; our varchar
 * columns use utf8mb4_unicode_ci — COLLATE is required on comparisons/assignments.
 */
export class NoahMeasureEhrIdToActionGuid1745645100020 implements MigrationInterface {
  name = 'NoahMeasureEhrIdToActionGuid1745645100020'

  public async up(queryRunner: QueryRunner): Promise<void> {
    const actionId = `JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.action_id')) COLLATE utf8mb4_unicode_ci`
    const sunoRowId = `JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.id')) COLLATE utf8mb4_unicode_ci`

    // Non-FITG measures: numeric Suno row id → action_id UUID
    await queryRunner.query(`
      UPDATE \`cdr_patient_measure\` m
      INNER JOIN \`cdr_source_capture\` c ON m.source_capture_id = c.id
      SET m.ehr_id = ${actionId}
      WHERE c.ehr_record_kind = 'patient_measure'
        AND m.type_code != 'FITG'
        AND m.deactivated_at IS NULL
        AND JSON_EXTRACT(c.raw_payload, '$.action_id') IS NOT NULL
        AND ${actionId} LIKE '%-%'
        AND m.ehr_id = ${sunoRowId}
    `)

    // FITG measures: {numericId}:fitg → {action_id}:fitg
    await queryRunner.query(`
      UPDATE \`cdr_patient_measure\` m
      INNER JOIN \`cdr_source_capture\` c ON m.source_capture_id = c.id
      SET m.ehr_id = CONCAT(${actionId}, ':fitg')
      WHERE c.ehr_record_kind = 'patient_measure'
        AND m.type_code = 'FITG'
        AND m.deactivated_at IS NULL
        AND JSON_EXTRACT(c.raw_payload, '$.action_id') IS NOT NULL
        AND ${actionId} LIKE '%-%'
        AND m.ehr_id = CONCAT(${sunoRowId}, ':fitg')
    `)

    // Source captures for patient_measure
    await queryRunner.query(`
      UPDATE \`cdr_source_capture\` c
      INNER JOIN \`cdr_patient_measure\` m ON m.source_capture_id = c.id
      SET c.ehr_record_id = m.ehr_id
      WHERE c.ehr_record_kind = 'patient_measure'
        AND m.deactivated_at IS NULL
        AND JSON_EXTRACT(c.raw_payload, '$.action_id') IS NOT NULL
    `)

    // Noah-sourced device rows tied to measure captures
    await queryRunner.query(`
      UPDATE \`cdr_patient_device\` d
      INNER JOIN \`cdr_source_capture\` c ON d.source_capture_id = c.id
      SET d.ehr_id = ${actionId}
      WHERE c.ehr_record_kind = 'patient_device'
        AND d.deactivated_at IS NULL
        AND JSON_EXTRACT(c.raw_payload, '$.action_id') IS NOT NULL
        AND ${actionId} LIKE '%-%'
        AND d.ehr_id = ${sunoRowId}
    `)

    // Deactivate legacy numeric rows when UUID row already exists (partial re-sync conflict)
    await queryRunner.query(`
      UPDATE \`cdr_patient_measure\` legacy
      INNER JOIN \`cdr_patient_measure\` canonical
        ON legacy.org_id = canonical.org_id
        AND legacy.ehr_system = canonical.ehr_system
        AND legacy.patient_id = canonical.patient_id
        AND legacy.type_code = canonical.type_code
        AND legacy.id != canonical.id
        AND canonical.deactivated_at IS NULL
        AND canonical.ehr_id LIKE '%-%'
      INNER JOIN \`cdr_source_capture\` c ON legacy.source_capture_id = c.id
      SET legacy.deactivated_at = NOW(3)
      WHERE legacy.deactivated_at IS NULL
        AND legacy.ehr_id = ${sunoRowId}
        AND JSON_EXTRACT(c.raw_payload, '$.action_id') IS NOT NULL
        AND canonical.ehr_id = ${actionId}
    `)
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Data migration — no safe automatic rollback
  }
}
