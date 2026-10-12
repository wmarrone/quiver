import type { EntityManager } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import { isActivePatient } from '../../../services/cdr/activePatient'
import { stampNoahPatientGuidUsing } from '../../../services/noahEs/noahEsLifecycleWriter'
import {
  normalizeDemographicsName,
  utcDateOnlyString,
  type NoahKbExportPatientBlock,
} from './noahKbExportParser'

export type PatientResolveOutcome =
  | {
      status: 'matched'
      patient: CdrPatient
      guidWritten: boolean
      matchBy: 'guid' | 'patient_no' | 'name'
    }
  | { status: 'skipped_no_match' }
  | { status: 'skipped_ambiguous'; matchCount: number }
  | { status: 'skipped_no_dob' }

export type EsPatientResolveOutcome = PatientResolveOutcome | { status: 'create_without_dob' }

export type NoahKbExportPatientResolveStats = {
  patientsSeen: number
  patientsMatched: number
  patientsSkipped: number
  patientsAmbiguous: number
  patientsMissingDob: number
  noahPatientGuidWritten: number
}

type DemographicsKey = string

function demographicsKey(given: string, family: string, dob: string): DemographicsKey {
  return `${given}\0${family}\0${dob}`
}

function nameKey(given: string, family: string): string {
  return `${given}\0${family}`
}

function asDate(value: Date | string | null | undefined): Date | null {
  if (value == null) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function isActive(patient: CdrPatient): boolean {
  return isActivePatient({
    ehrSystem: patient.ehrSystem,
    deactivatedAt: asDate(patient.deactivatedAt),
    noahDeletedAt: asDate(patient.noahDeletedAt),
    noahMergedIntoPatientId: patient.noahMergedIntoPatientId ?? null,
  })
}

/**
 * Shared NOAH patient matcher for KB import and NOAH ES harvest.
 * GUID matches include deactivated rows. Name matches use active rows only.
 */
export class NoahKbExportPatientResolver {
  private readonly guidIndex = new Map<string, CdrPatient>()
  private readonly ambiguousGuids = new Set<string>()
  private readonly demographicsIndex = new Map<DemographicsKey, CdrPatient[]>()
  private readonly nameIndex = new Map<string, CdrPatient[]>()
  private readonly ehrIdIndex = new Map<string, CdrPatient[]>()

  constructor(patients: CdrPatient[]) {
    for (const patient of patients) {
      this.indexPatient(patient)
    }
  }

  static async load(manager: EntityManager, orgId: number): Promise<NoahKbExportPatientResolver> {
    // DATE columns via TypeORM can shift by timezone (e.g. 1947-11-08 → 1947-11-07).
    // DATE_FORMAT keeps calendar date aligned with Noah export + Suno birthdate.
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
    }> = await manager.query(
      `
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
      `,
      [orgId],
    )

    const patients = rows.map((row) => Object.assign(new CdrPatient(), row))
    return new NoahKbExportPatientResolver(patients)
  }

  resolve(
    block: Pick<
      NoahKbExportPatientBlock,
      'noahPatientGuid' | 'firstName' | 'lastName' | 'dateOfBirth'
    >,
  ): PatientResolveOutcome {
    const byGuid = this.matchGuid(block.noahPatientGuid)
    if (byGuid != null) return byGuid

    const dob = utcDateOnlyString(block.dateOfBirth)
    if (dob == null) {
      return { status: 'skipped_no_dob' }
    }

    const given = normalizeDemographicsName(block.firstName)
    const family = normalizeDemographicsName(block.lastName)
    if (given.length === 0 || family.length === 0) {
      return { status: 'skipped_no_match' }
    }

    return this.matchDemographics(given, family, dob)
  }

  /**
   * ES harvest. PatientNo matching stays off until Suno confirms it equals ehr_id.
   * A chart with no birth date skips the name-and-birth-date step. Zero active
   * null-GUID rows with that name means create; one or more means ambiguous.
   */
  resolveForEs(
    block: {
      noahPatientGuid: string
      firstName: string | null
      lastName: string | null
      dateOfBirth: string | null
      patientNo?: string | null
    },
    options: { matchPatientNo?: boolean } = {},
  ): EsPatientResolveOutcome {
    const byGuid = this.matchGuid(block.noahPatientGuid)
    if (byGuid != null) return byGuid

    if (options.matchPatientNo === true) {
      const patientNo = block.patientNo?.trim() ?? ''
      if (patientNo.length > 0) {
        const hits = this.ehrIdIndex.get(patientNo) ?? []
        if (hits.length > 1) return { status: 'skipped_ambiguous', matchCount: hits.length }
        if (hits.length === 1) {
          return { status: 'matched', patient: hits[0]!, guidWritten: true, matchBy: 'patient_no' }
        }
      }
    }

    const given = normalizeDemographicsName(block.firstName)
    const family = normalizeDemographicsName(block.lastName)
    const dob = utcDateOnlyString(block.dateOfBirth)
    if (dob == null) {
      if (given.length === 0 || family.length === 0) {
        return { status: 'create_without_dob' }
      }
      const named = this.nameIndex.get(nameKey(given, family)) ?? []
      if (named.length === 0) return { status: 'create_without_dob' }
      return { status: 'skipped_ambiguous', matchCount: named.length }
    }
    if (given.length === 0 || family.length === 0) {
      return { status: 'skipped_no_match' }
    }
    return this.matchDemographics(given, family, dob)
  }

  /** Stamp resolver cache after a bootstrap write. */
  registerGuid(patient: CdrPatient, guid: string): void {
    patient.noahPatientGuid = guid
    const key = guid.trim().toLowerCase()
    if (this.ambiguousGuids.has(key)) return
    const existing = this.guidIndex.get(key)
    if (existing != null && existing.id !== patient.id) {
      this.guidIndex.delete(key)
      this.ambiguousGuids.add(key)
      return
    }
    this.guidIndex.set(key, patient)
    this.removeFromNameIndexes(patient)
  }

  /** Keep the in-memory index current for a patient this harvest inserted. */
  registerCreated(patient: CdrPatient): void {
    this.indexPatient(patient)
  }

  private matchGuid(guid: string): PatientResolveOutcome | null {
    const guidKey = guid.trim().toLowerCase()
    if (guidKey.length === 0) return null
    if (this.ambiguousGuids.has(guidKey)) {
      return { status: 'skipped_ambiguous', matchCount: 2 }
    }
    const byGuid = this.guidIndex.get(guidKey)
    if (byGuid != null) {
      return { status: 'matched', patient: byGuid, guidWritten: false, matchBy: 'guid' }
    }
    return null
  }

  private matchDemographics(given: string, family: string, dob: string): PatientResolveOutcome {
    const candidates = this.demographicsIndex.get(demographicsKey(given, family, dob)) ?? []
    if (candidates.length === 0) return { status: 'skipped_no_match' }
    if (candidates.length > 1) return { status: 'skipped_ambiguous', matchCount: candidates.length }
    return { status: 'matched', patient: candidates[0]!, guidWritten: true, matchBy: 'name' }
  }

  private indexPatient(patient: CdrPatient): void {
    const guid = patient.noahPatientGuid?.trim() ?? ''
    if (guid.length > 0) {
      const key = guid.toLowerCase()
      if (this.ambiguousGuids.has(key)) return
      if (this.guidIndex.has(key)) {
        this.guidIndex.delete(key)
        this.ambiguousGuids.add(key)
      } else {
        this.guidIndex.set(key, patient)
      }
      return
    }
    if (!isActive(patient)) return
    const given = normalizeDemographicsName(patient.givenName)
    const family = normalizeDemographicsName(patient.familyName)
    if (given.length > 0 && family.length > 0) {
      const named = nameKey(given, family)
      const nameList = this.nameIndex.get(named) ?? []
      nameList.push(patient)
      this.nameIndex.set(named, nameList)
      const dob = utcDateOnlyString(patient.dateOfBirth)
      if (dob != null) {
        const key = demographicsKey(given, family, dob)
        const list = this.demographicsIndex.get(key) ?? []
        list.push(patient)
        this.demographicsIndex.set(key, list)
      }
    }
    const ehrId = patient.ehrId?.trim() ?? ''
    if (ehrId.length > 0) {
      const list = this.ehrIdIndex.get(ehrId) ?? []
      list.push(patient)
      this.ehrIdIndex.set(ehrId, list)
    }
  }

  private removeFromNameIndexes(patient: CdrPatient): void {
    const given = normalizeDemographicsName(patient.givenName)
    const family = normalizeDemographicsName(patient.familyName)
    if (given.length === 0 || family.length === 0) return
    const named = this.nameIndex.get(nameKey(given, family))
    if (named != null) {
      const next = named.filter((row) => row.id !== patient.id)
      if (next.length === 0) this.nameIndex.delete(nameKey(given, family))
      else this.nameIndex.set(nameKey(given, family), next)
    }
    const dob = utcDateOnlyString(patient.dateOfBirth)
    if (dob == null) return
    const key = demographicsKey(given, family, dob)
    const list = this.demographicsIndex.get(key)
    if (list == null) return
    const next = list.filter((row) => row.id !== patient.id)
    if (next.length === 0) this.demographicsIndex.delete(key)
    else this.demographicsIndex.set(key, next)
  }
}

export async function stampNoahPatientGuidIfNeeded(
  manager: EntityManager,
  patient: CdrPatient,
  guid: string,
  resolver: NoahKbExportPatientResolver,
): Promise<boolean> {
  const normalized = guid.trim()
  if (normalized.length === 0) return false

  if (patient.noahPatientGuid != null) {
    if (patient.noahPatientGuid.toLowerCase() === normalized.toLowerCase()) {
      return false
    }
    return false
  }

  const stamped = await stampNoahPatientGuidUsing(manager, {
    orgId: patient.orgId,
    patientId: patient.id,
    guid: normalized,
  })
  if (!stamped) return false
  patient.noahPatientGuid = normalized.toLowerCase()
  resolver.registerGuid(patient, normalized)
  return true
}
