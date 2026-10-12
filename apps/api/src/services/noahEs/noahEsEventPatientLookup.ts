import type { EntityManager } from 'typeorm'
import { CdrPatient } from '../../entities/CdrPatient'
import { normalizeDemographicsName } from '../../cdr/adapters/suno/noahKbExportParser'
import { NoahKbExportPatientResolver } from '../../cdr/adapters/suno/noahKbExportPatientResolve'
import { NOAH_ES_EHR_CODE } from '../cdr/activePatient'

/**
 * Event-path lookup. The GUID compare and the birth-date compare are bare
 * columns so they can use indexes. A chart with no birth date is limited to
 * the lowercase family name, not every active patient without a GUID.
 * `resolveForEs` on the returned resolver is still the shared comparison.
 */
export function noahEsEventPatientLookupSql(): string {
  return `
    SELECT
      id,
      org_id AS orgId,
      slug,
      ehr_system AS ehrSystem,
      ehr_id AS ehrId,
      noah_patient_guid AS noahPatientGuid,
      noah_deleted_at AS noahDeletedAt,
      noah_merged_into_patient_id AS noahMergedIntoPatientId,
      given_name AS givenName,
      family_name AS familyName,
      DATE_FORMAT(date_of_birth, '%Y-%m-%d') AS dateOfBirth,
      deactivated_at AS deactivatedAt
    FROM cdr_patient
    WHERE org_id = ?
      AND (
        noah_patient_guid = ?
        OR (
          deactivated_at IS NULL
          AND noah_patient_guid IS NULL
          AND NOT (
            ehr_system = ${NOAH_ES_EHR_CODE}
            AND (noah_deleted_at IS NOT NULL OR noah_merged_into_patient_id IS NOT NULL)
          )
          AND (
            (? IS NOT NULL AND date_of_birth = ?)
            OR (? IS NULL AND CHAR_LENGTH(?) > 0 AND LOWER(TRIM(family_name)) = ?)
          )
        )
      )
  `
}

export async function loadNoahEsEventPatients(
  manager: EntityManager,
  orgId: number,
  input: { guid: string; dateOfBirth: string | null; familyName: string | null },
): Promise<NoahKbExportPatientResolver> {
  const guid = input.guid.trim().toLowerCase()
  const dob = input.dateOfBirth
  const family = normalizeDemographicsName(input.familyName)
  const rows: Array<{
    id: number
    orgId: number
    slug: string
    ehrSystem: number | null
    ehrId: string | null
    noahPatientGuid: string | null
    noahDeletedAt: Date | string | null
    noahMergedIntoPatientId: number | null
    givenName: string | null
    familyName: string | null
    dateOfBirth: string | null
    deactivatedAt: Date | string | null
  }> = await manager.query(noahEsEventPatientLookupSql(), [
    orgId,
    guid,
    dob,
    dob,
    dob,
    family,
    family,
  ])
  const patients = rows.map((row) => Object.assign(new CdrPatient(), row))
  return new NoahKbExportPatientResolver(patients)
}
