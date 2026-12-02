import type { DataSource } from 'typeorm'
import { PlatformSetting } from '../../entities/PlatformSetting'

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
  try {
    const repo = dataSource.getRepository(PlatformSetting)
    if (repo == null || typeof repo.findOne !== 'function') return false
    const row = await repo.findOne({
      where: { settingKey: 'platform.care_visit_workspace' },
    })
    return row != null && typeof row.valueJson === 'boolean' ? row.valueJson : false
  } catch {
    return false
  }
}

export function createCareVisitWorkspaceGate(dataSource: DataSource): CareVisitWorkspaceGate {
  return (effectiveOrgId: number) => isCareVisitWorkspaceEnabled(dataSource, effectiveOrgId)
}
