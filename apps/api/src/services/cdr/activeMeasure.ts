/** A measure is an input to REM, Bullseye, and ASI only while it is active. */
export function activeMeasureSql(alias = 'measure'): string {
  return `${alias}.deactivatedAt IS NULL`
}

/**
 * Noah-side link: the measure's ehr id is the action, or the session and
 * capture point at that action. KB-export and Suno-carried rows use the
 * second arm. `noah_source` is one of the three Noah-side values.
 */
export function noahSideMeasureOnLocatorSql(measure: string, locator: string): string {
  return `${measure}.noah_source IN ('noah_es_api', 'noah_kb_export', 'suno_api')
    AND (
      ${measure}.ehr_id = ${locator}.action_id
      OR (
        ${locator}.session_id IS NOT NULL
        AND ${measure}.ehr_session_id = ${locator}.session_id
        AND EXISTS (
          SELECT 1 FROM cdr_source_capture cap
          WHERE cap.id = ${measure}.source_capture_id
            AND cap.ehr_record_id = ${locator}.action_id
        )
      )
    )`
}
