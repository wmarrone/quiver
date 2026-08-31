import type { CdrManagedCarePlan } from '../../../entities/CdrManagedCarePlan'
import { isRecord } from './guards'
import { applyEhrTimestamps } from './sunoEhrTimestamps'

function trim(s: unknown): string | null {
  if (typeof s !== 'string') return null
  const t = s.trim()
  return t.length > 0 ? t : null
}

function numIdToString(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  if (typeof v === 'string' && v.trim().length > 0) return v.trim()
  return null
}

export function projectCdrManagedCarePlanFromSunoV1(payload: unknown): Partial<CdrManagedCarePlan> {
  if (!isRecord(payload)) return {}

  const provider = isRecord(payload.managed_care_provider) ? payload.managed_care_provider : null

  const out: Partial<CdrManagedCarePlan> = {
    ehrId: numIdToString(payload.id),
    name: trim(payload.name) ?? '',
    managedCareProviderEhrId: provider != null ? numIdToString(provider.id) : null,
    managedCareProviderName: provider != null ? trim(provider.name) : null,
  }

  applyEhrTimestamps(payload, out)

  if (payload.is_active === false) {
    out.deactivatedAt = out.ehrUpdatedAt ?? new Date()
  } else if (payload.is_active === true) {
    out.deactivatedAt = null
  }

  return out
}
