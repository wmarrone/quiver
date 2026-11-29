import { requireNoahEsEhrSystem } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { CdrPatient } from '../../entities/CdrPatient'

/** Catalog code for Noah ES. Not the string `noah_es`. */
export const NOAH_ES_EHR_CODE = requireNoahEsEhrSystem().code

export function noahOnlyPatientSql(alias = 'patient'): string {
  return `${alias}.ehrSystem = ${NOAH_ES_EHR_CODE}`
}

/** Same predicate as `noahOnlyPatientSql`, for SQL that names columns. */
export function noahOnlyPatientColumnSql(alias: string): string {
  return `${alias}.ehr_system = ${NOAH_ES_EHR_CODE}`
}

/**
 * `includeDeactivated` still hides a Noah-only patient Noah has deleted or
 * merged away. A Suno-matched patient stays.
 */
export function noahRetiredPatientSql(alias = 'patient'): string {
  return `NOT (${noahOnlyPatientSql(alias)} AND (${alias}.noahDeletedAt IS NOT NULL OR ${alias}.noahMergedIntoPatientId IS NOT NULL))`
}

/** Column form of `noahRetiredPatientSql` for raw SQL. */
export function noahRetiredPatientColumnSql(alias: string): string {
  return `NOT (${noahOnlyPatientColumnSql(alias)} AND (${alias}.noah_deleted_at IS NOT NULL OR ${alias}.noah_merged_into_patient_id IS NOT NULL))`
}

/**
 * The Noah link is live: a guid is stored, the lifecycle columns are clear,
 * and no deleted or merged tombstone exists for that guid.
 */
export function noahLinkActiveSql(alias = 'patient'): string {
  // One line, single spaces. TypeORM only rewrites `alias.property` when a space,
  // `=`, `,` or a bracket follows it, so a line break after a property name would
  // leave it unmapped and MySQL would reject the query.
  return [
    `${alias}.noahPatientGuid IS NOT NULL`,
    `AND ${alias}.noahDeletedAt IS NULL`,
    `AND ${alias}.noahMergedIntoPatientId IS NULL`,
    `AND NOT EXISTS (SELECT 1 FROM noah_es_guid_tombstone tomb`,
    `WHERE tomb.org_id = ${alias}.orgId`,
    `AND tomb.noah_guid = ${alias}.noahPatientGuid`,
    `AND tomb.kind IN ('deleted', 'merged'))`,
  ].join(' ')
}

/** Same rule as `noahLinkActiveSql` for a loaded row. `tombstone` is a deleted or merged guid. */
export function isNoahLinkActive(
  row: {
    noahPatientGuid: string | null
    noahDeletedAt: Date | string | null
    noahMergedIntoPatientId: number | null
  },
  tombstone: boolean,
): boolean {
  return (
    row.noahPatientGuid != null &&
    row.noahDeletedAt == null &&
    row.noahMergedIntoPatientId == null &&
    !tombstone
  )
}

/**
 * A patient stays on search unless the EHR deactivated them, or Noah is their
 * only source and Noah has deleted or merged them away.
 */
export function activePatientSql(alias = 'patient'): string {
  return `${alias}.deactivatedAt IS NULL AND ${noahRetiredPatientSql(alias)}`
}

export function isNoahOnlyPatient(row: { ehrSystem: number | null }): boolean {
  return row.ehrSystem === NOAH_ES_EHR_CODE
}

export function isActivePatient(row: {
  ehrSystem: number | null
  deactivatedAt: Date | null
  noahDeletedAt: Date | null
  noahMergedIntoPatientId: number | null
}): boolean {
  if (row.deactivatedAt != null) return false
  if (!isNoahOnlyPatient(row)) return true
  return row.noahDeletedAt == null && row.noahMergedIntoPatientId == null
}

/** A Noah-only merged alias loads the survivor once. Other slugs load themselves. */
export async function resolveChartPatient(
  dataSource: DataSource,
  orgId: number,
  slug: string,
): Promise<CdrPatient | null> {
  const patient = await dataSource.getRepository(CdrPatient).findOne({ where: { slug, orgId } })
  if (patient == null) return null
  if (!isNoahOnlyPatient(patient) || patient.noahMergedIntoPatientId == null) return patient
  return dataSource.getRepository(CdrPatient).findOne({
    where: { id: patient.noahMergedIntoPatientId, orgId },
  })
}
