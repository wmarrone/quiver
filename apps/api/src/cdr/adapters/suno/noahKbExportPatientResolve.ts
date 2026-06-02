import type { EntityManager } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import {
  normalizeDemographicsName,
  utcDateOnlyString,
  type NoahKbExportPatientBlock,
} from './noahKbExportParser'

export type PatientResolveOutcome =
  | { status: 'matched'; patient: CdrPatient; guidWritten: boolean }
  | { status: 'skipped_no_match' }
  | { status: 'skipped_ambiguous'; matchCount: number }
  | { status: 'skipped_no_dob' }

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

export class NoahKbExportPatientResolver {
  private readonly guidIndex = new Map<string, CdrPatient>()
  private readonly demographicsIndex = new Map<DemographicsKey, CdrPatient[]>()

  constructor(patients: CdrPatient[]) {
    for (const patient of patients) {
      if (patient.noahPatientGuid != null && patient.noahPatientGuid.trim().length > 0) {
        this.guidIndex.set(patient.noahPatientGuid.trim().toLowerCase(), patient)
      } else {
        const given = normalizeDemographicsName(patient.givenName)
        const family = normalizeDemographicsName(patient.familyName)
        const dob = utcDateOnlyString(patient.dateOfBirth)
        if (given.length === 0 || family.length === 0 || dob == null) continue
        const key = demographicsKey(given, family, dob)
        const list = this.demographicsIndex.get(key) ?? []
        list.push(patient)
        this.demographicsIndex.set(key, list)
      }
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
      givenName: string | null
      familyName: string | null
      dateOfBirth: string | null
    }> = await manager.query(
      `
        SELECT
          id,
          org_id AS orgId,
          slug,
          ehr_system AS ehrSystem,
          ehr_id AS ehrId,
          noah_patient_guid AS noahPatientGuid,
          given_name AS givenName,
          family_name AS familyName,
          DATE_FORMAT(date_of_birth, '%Y-%m-%d') AS dateOfBirth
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
    const guid = block.noahPatientGuid.trim()
    const guidKey = guid.toLowerCase()

    const byGuid = this.guidIndex.get(guidKey)
    if (byGuid != null) {
      return { status: 'matched', patient: byGuid, guidWritten: false }
    }

    const dob = utcDateOnlyString(block.dateOfBirth)
    if (dob == null) {
      return { status: 'skipped_no_dob' }
    }

    const given = normalizeDemographicsName(block.firstName)
    const family = normalizeDemographicsName(block.lastName)
    if (given.length === 0 || family.length === 0) {
      return { status: 'skipped_no_match' }
    }

    const candidates = this.demographicsIndex.get(demographicsKey(given, family, dob)) ?? []
    if (candidates.length === 0) {
      return { status: 'skipped_no_match' }
    }
    if (candidates.length > 1) {
      return { status: 'skipped_ambiguous', matchCount: candidates.length }
    }

    const patient = candidates[0]!
    return { status: 'matched', patient, guidWritten: true }
  }

  /** Stamp resolver cache after a bootstrap write. */
  registerGuid(patient: CdrPatient, guid: string): void {
    patient.noahPatientGuid = guid
    this.guidIndex.set(guid.trim().toLowerCase(), patient)

    const given = normalizeDemographicsName(patient.givenName)
    const family = normalizeDemographicsName(patient.familyName)
    const dob = utcDateOnlyString(patient.dateOfBirth)
    if (given.length === 0 || family.length === 0 || dob == null) return
    const key = demographicsKey(given, family, dob)
    const list = this.demographicsIndex.get(key)
    if (list != null) {
      const idx = list.findIndex((p) => p.id === patient.id)
      if (idx >= 0) list.splice(idx, 1)
      if (list.length === 0) this.demographicsIndex.delete(key)
    }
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
    // Conflicting GUID — do not overwrite
    console.warn(
      `CDR NOAH KB import patient=${patient.id} has noah_patient_guid=${patient.noahPatientGuid} ` +
        `but export has ${normalized} — skipping GUID write`,
    )
    return false
  }

  patient.noahPatientGuid = normalized
  await manager.getRepository(CdrPatient).save(patient)
  resolver.registerGuid(patient, normalized)
  return true
}
