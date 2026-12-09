import type { DataSource } from 'typeorm'
import { readDbOnlyBooleanSetting } from '../../platformSettings/PlatformSettingsService'

export type PatientIntakeViewGate = () => Promise<boolean>

/**
 * Single server-side rollout gate for the Arrow Care patient intake view and
 * unmatched intake queue (QVR-45 / QVR-221).
 *
 * Platform-wide DB-only boolean (`platform.patient_intake_view_enabled`),
 * uncached, fail-closed to `false` on missing/invalid/failed DB read, with
 * zero env-var override.
 */
export async function isPatientIntakeViewEnabled(dataSource: DataSource): Promise<boolean> {
  return readDbOnlyBooleanSetting(dataSource, 'platform.patient_intake_view_enabled')
}

export function createPatientIntakeViewGate(dataSource: DataSource): PatientIntakeViewGate {
  return () => isPatientIntakeViewEnabled(dataSource)
}
