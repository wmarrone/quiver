import type { DataSource } from 'typeorm'
import { PlatformSetting } from '../../../entities/PlatformSetting'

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
  try {
    const repo = dataSource.getRepository(PlatformSetting)
    if (repo == null || typeof repo.findOne !== 'function') return false
    const row = await repo.findOne({
      where: { settingKey: 'platform.patient_intake_view_enabled' },
    })
    return row != null && typeof row.valueJson === 'boolean' ? row.valueJson : false
  } catch {
    return false
  }
}

export function createPatientIntakeViewGate(dataSource: DataSource): PatientIntakeViewGate {
  return () => isPatientIntakeViewEnabled(dataSource)
}
