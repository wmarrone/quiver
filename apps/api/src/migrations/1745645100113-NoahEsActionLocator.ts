import { requireNoahEsEhrSystem } from '@quiver/types'
import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: contract
 * @migration-contract: FEAT-50
 *
 * Locator so a capture-only NOAH ES action can be found for its patient.
 * The capture hash is unchanged: the patient id is not written into the payload.
 */
export class NoahEsActionLocator1745645100113 implements MigrationInterface {
  name = 'NoahEsActionLocator1745645100113'

  public async up(queryRunner: QueryRunner): Promise<void> {
    const noahEs = requireNoahEsEhrSystem().code
    await queryRunner.query(`
      CREATE TABLE \`noah_es_action_locator\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`action_id\` varchar(128) NOT NULL,
        \`patient_id\` int NOT NULL,
        \`session_id\` varchar(64) NULL,
        \`data_type\` smallint UNSIGNED NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_noah_es_action_locator_org_action\` (\`org_id\`, \`action_id\`),
        KEY \`IX_noah_es_action_locator_org_patient\` (\`org_id\`, \`patient_id\`),
        CONSTRAINT \`FK_noah_es_action_locator_org\`
          FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`),
        CONSTRAINT \`FK_noah_es_action_locator_patient\`
          FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      INSERT IGNORE INTO \`noah_es_action_locator\`
        (\`org_id\`, \`action_id\`, \`patient_id\`, \`session_id\`, \`data_type\`)
      SELECT
        m.org_id,
        LOWER(c.ehr_record_id),
        m.patient_id,
        NULLIF(LEFT(m.ehr_session_id, 64), ''),
        CASE
          WHEN JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.dataTypeCode')) REGEXP '^[0-9]+$'
            AND CAST(JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.dataTypeCode')) AS UNSIGNED) <= 65535
            THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.dataTypeCode')) AS UNSIGNED)
          WHEN JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.DataTypeCode')) REGEXP '^[0-9]+$'
            AND CAST(JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.DataTypeCode')) AS UNSIGNED) <= 65535
            THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.DataTypeCode')) AS UNSIGNED)
          ELSE NULL
        END
      FROM \`cdr_patient_measure\` m
      INNER JOIN \`cdr_source_capture\` c ON c.id = m.source_capture_id
      WHERE m.noah_source = 'noah_es_api'
        AND c.ehr_record_kind = 'patient_action'
        AND c.ehr_record_id IS NOT NULL
    `)
    await queryRunner.query(`
      INSERT IGNORE INTO \`noah_es_action_locator\`
        (\`org_id\`, \`action_id\`, \`patient_id\`, \`session_id\`, \`data_type\`)
      SELECT
        c.org_id,
        LOWER(c.ehr_record_id),
        p.id,
        CASE
          WHEN CHAR_LENGTH(LOWER(COALESCE(
            CASE WHEN JSON_TYPE(JSON_EXTRACT(c.raw_payload, '$.sessionId')) = 'STRING'
              THEN JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.sessionId')) END,
            CASE WHEN JSON_TYPE(JSON_EXTRACT(c.raw_payload, '$.SessionId')) = 'STRING'
              THEN JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.SessionId')) END
          ))) BETWEEN 1 AND 64
            THEN LOWER(COALESCE(
              CASE WHEN JSON_TYPE(JSON_EXTRACT(c.raw_payload, '$.sessionId')) = 'STRING'
                THEN JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.sessionId')) END,
              CASE WHEN JSON_TYPE(JSON_EXTRACT(c.raw_payload, '$.SessionId')) = 'STRING'
                THEN JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.SessionId')) END
            ))
          ELSE NULL
        END,
        CASE
          WHEN JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.dataTypeCode')) REGEXP '^[0-9]+$'
            AND CAST(JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.dataTypeCode')) AS UNSIGNED) <= 65535
            THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.dataTypeCode')) AS UNSIGNED)
          WHEN JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.DataTypeCode')) REGEXP '^[0-9]+$'
            AND CAST(JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.DataTypeCode')) AS UNSIGNED) <= 65535
            THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.DataTypeCode')) AS UNSIGNED)
          ELSE NULL
        END
      FROM \`cdr_source_capture\` c
      INNER JOIN \`cdr_patient\` p
        ON p.org_id = c.org_id
       AND p.noah_patient_guid = LOWER(COALESCE(
         CASE WHEN JSON_TYPE(JSON_EXTRACT(c.raw_payload, '$.patientId')) = 'STRING'
           THEN JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.patientId')) END,
         CASE WHEN JSON_TYPE(JSON_EXTRACT(c.raw_payload, '$.PatientId')) = 'STRING'
           THEN JSON_UNQUOTE(JSON_EXTRACT(c.raw_payload, '$.PatientId')) END
       )) COLLATE utf8mb4_unicode_ci
      WHERE c.ehr_system = ${noahEs}
        AND c.ehr_record_kind = 'patient_action'
        AND c.superseded_at IS NULL
        AND c.ehr_record_id IS NOT NULL
        AND p.noah_patient_guid REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND NOT EXISTS (
          SELECT 1 FROM \`noah_es_action_locator\` l
          WHERE l.org_id = c.org_id
            AND l.action_id = LOWER(c.ehr_record_id) COLLATE utf8mb4_unicode_ci
        )
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`noah_es_action_locator\``)
  }
}
