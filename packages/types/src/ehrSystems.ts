export interface EhrSystemDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/** Authoritative EHR / OMS systems for CDR ingestion. DB stores `code`; API/UI use `key`. */
export const EHR_SYSTEMS: readonly EhrSystemDefinition[] = [
  {
    code: 1,
    key: 'suno',
    name: 'Suno',
    description: 'Suno practice management / EHR exports.',
  },
  {
    code: 2,
    key: 'counselear',
    name: 'CounselEAR',
    description: 'CounselEAR clinical / office system.',
  },
  {
    code: 3,
    key: 'blueprint',
    name: 'Blueprint',
    description: 'Blueprint OMS / clinical system.',
  },
  {
    code: 4,
    key: 'sycle',
    name: 'Sycle',
    description: 'Sycle practice management.',
  },
  {
    code: 5,
    key: 'noah_es',
    name: 'NOAH ES',
    description: 'HIMSA NOAH ES clinical backfill. Not an organization EHR binding.',
  },
] as const

export type EhrSystemKey = (typeof EHR_SYSTEMS)[number]['key']

export const EHR_SYSTEM_BY_CODE: ReadonlyMap<number, EhrSystemDefinition> = new Map(
  EHR_SYSTEMS.map((t) => [t.code, t]),
)

export const EHR_SYSTEM_BY_KEY: ReadonlyMap<string, EhrSystemDefinition> = new Map(
  EHR_SYSTEMS.map((t) => [t.key, t]),
)

export function isEhrSystemKey(value: string): value is EhrSystemKey {
  return EHR_SYSTEM_BY_KEY.has(value)
}

/**
 * Organization EHR binding. `noah_es` is a capture and measure source, not a
 * practice management system an org row may point at.
 */
export function rejectOrgEhrBinding(
  ehrSystem: number | null,
  ehrPracticeId: string | null,
): string | null {
  if (ehrPracticeId != null && ehrPracticeId.trim().length > 0 && ehrSystem == null) {
    return 'ehrSystem is required when ehrPracticeId is set'
  }
  if (ehrSystem == null) return null
  const row = EHR_SYSTEM_BY_CODE.get(ehrSystem)
  if (row == null) return 'ehrSystem is not a known EHR system code'
  if (row.key === 'noah_es') return 'noah_es is not an organization EHR binding'
  return null
}

export function requireNoahEsEhrSystem(): EhrSystemDefinition {
  const row = EHR_SYSTEM_BY_KEY.get('noah_es')
  if (row == null) {
    throw new Error('EHR catalog is missing noah_es')
  }
  return row
}

/** Fail closed at module load when the catalog has no Suno row. */
export function requireSunoEhrSystem(): EhrSystemDefinition {
  const suno = EHR_SYSTEM_BY_KEY.get('suno')
  if (suno == null) {
    throw new Error('EHR catalog is missing suno')
  }
  return suno
}

/** Fields needed to format an org / practice display name with EHR binding. */
export type EhrBindingNameFields = {
  name?: string | null
  ehrSystem?: number | null
  ehrPracticeId?: string | null
}

/** Em dash when a human-readable org name is unavailable. */
export const MISSING_ORG_NAME = '—'

/**
 * Vendor + practice id for display (`Suno 1333`). Omits the missing half.
 * Returns null when both are unset.
 */
export function formatEhrBindingLabel(
  ehrSystem: number | null | undefined,
  ehrPracticeId: string | null | undefined,
): string | null {
  const vendor = ehrSystem != null ? EHR_SYSTEM_BY_CODE.get(ehrSystem)?.name : undefined
  const id = ehrPracticeId != null && ehrPracticeId.trim() !== '' ? ehrPracticeId.trim() : undefined
  if (vendor != null && id != null) return `${vendor} ${id}`
  if (vendor != null) return vendor
  if (id != null) return id
  return null
}

/**
 * Legal name with optional `(Vendor id)` suffix. Display only — never persist or PATCH.
 * Returns {@link MISSING_ORG_NAME} when `org` is missing or has no name and no binding.
 */
export function formatOrgNameWithEhrBinding(org: EhrBindingNameFields | null | undefined): string {
  if (org == null) return MISSING_ORG_NAME
  const name = org.name?.trim() ?? ''
  const binding = formatEhrBindingLabel(org.ehrSystem, org.ehrPracticeId)
  if (name.length === 0) return binding ?? MISSING_ORG_NAME
  if (binding == null) return name
  return `${name} (${binding})`
}

/**
 * Sidebar / compact label: truncate the legal name, then append ` (Vendor id)`
 * so the practice id is not eaten by the character cap.
 */
export function truncateOrgNameWithEhrBinding(
  org: EhrBindingNameFields | null | undefined,
  max = 28,
): string {
  const full = formatOrgNameWithEhrBinding(org)
  if (full.length <= max) return full
  const binding = org != null ? formatEhrBindingLabel(org.ehrSystem, org.ehrPracticeId) : null
  const name = org?.name?.trim() ?? ''
  if (binding != null && name.length > 0) {
    const suffix = ` (${binding})`
    const budget = max - suffix.length
    if (budget <= 1) return `…${suffix}`
    const namePart = name.length <= budget ? name : `${name.slice(0, budget - 1)}…`
    return `${namePart}${suffix}`
  }
  if (full.length <= max) return full
  return `${full.slice(0, Math.max(1, max - 1))}…`
}
