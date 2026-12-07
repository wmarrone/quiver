import type { DataSource } from 'typeorm'
import { readDbOnlyBooleanSetting } from '../platformSettings/PlatformSettingsService'

export type CareVisitWorkspaceGate = (effectiveOrgId: number) => Promise<boolean>

/**
 * Single server-side rollout gate for the Arrow Care visit workspace and non-test Care presenter
 * screens (QVR-268).
 *
 * Platform-wide DB-only boolean (`platform.care_visit_workspace`), uncached, fail-closed to
 * `false` on missing/invalid/failed DB read, with zero env-var override (Mark ruling 526f5e2a;
 * BH268P-1). Retains `effectiveOrgId` on the signature so any future scope change stays behind
 * this one seam.
 */
export async function isCareVisitWorkspaceEnabled(
  dataSource: DataSource,
  _effectiveOrgId: number,
): Promise<boolean> {
  return readDbOnlyBooleanSetting(dataSource, 'platform.care_visit_workspace')
}

export function createCareVisitWorkspaceGate(dataSource: DataSource): CareVisitWorkspaceGate {
  return (effectiveOrgId: number) => isCareVisitWorkspaceEnabled(dataSource, effectiveOrgId)
}
