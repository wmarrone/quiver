import type { OpsListContext } from '@/components/operational/opsListContext'

export const OPS_OWNER_ALL = '__all__'
export const OPS_OWNER_NETWORK_WIDE = '__network__'
export const OPS_OWNER_NETWORK_LABEL = 'Network-wide'

export type OpsOwnerRow = {
  ownerOrgSlug: string
  ownerName: string
  scope?: string
}

export type OpsOwnerOption = {
  value: string
  label: string
}

/** True when the list page is already scoped to a single practice, location, or operating unit. */
export function isOwnerScopedByContext(context?: OpsListContext): boolean {
  return (
    context?.practiceSlug != null ||
    context?.locationSlug != null ||
    context?.operatingUnitSlug != null
  )
}

/** Owner table-column display label (single source of truth shared across IWMS lists). */
export function opsOwnerLabel(row: OpsOwnerRow): string {
  return row.scope === 'network' ? OPS_OWNER_NETWORK_LABEL : row.ownerName
}

/** Stable filter key for a row: dedicated sentinel for network-wide rows, ownerOrgSlug otherwise. */
export function opsOwnerKey(row: OpsOwnerRow): string {
  return row.scope === 'network' ? OPS_OWNER_NETWORK_WIDE : row.ownerOrgSlug
}

/**
 * Derive Owner filter options strictly from the currently loaded rows:
 * - "Network-wide" first when any row has `scope === 'network'`
 * - Distinct practices sorted A-Z by ownerName, breaking exact-label ties by ownerOrgSlug
 * - Only on an exact label collision (including a practice named "Network-wide" when
 *   network-wide rows are present) append ` (<ownerOrgSlug>)` so visible labels stay unique.
 */
export function buildOpsOwnerOptions(rows: readonly OpsOwnerRow[]): OpsOwnerOption[] {
  let hasNetworkWide = false
  const practices = new Map<string, string>()

  for (const row of rows) {
    if (row.scope === 'network') {
      hasNetworkWide = true
    } else if (!practices.has(row.ownerOrgSlug)) {
      practices.set(row.ownerOrgSlug, row.ownerName)
    }
  }

  const labelCounts = new Map<string, number>()
  if (hasNetworkWide) {
    labelCounts.set(OPS_OWNER_NETWORK_LABEL, 1)
  }
  for (const name of practices.values()) {
    labelCounts.set(name, (labelCounts.get(name) ?? 0) + 1)
  }

  const sortedPractices = [...practices.entries()]
    .map(([slug, name]) => ({ slug, name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug))
    .map(({ slug, name }) => ({
      value: slug,
      label: (labelCounts.get(name) ?? 0) > 1 ? `${name} (${slug})` : name,
    }))

  return hasNetworkWide
    ? [{ value: OPS_OWNER_NETWORK_WIDE, label: OPS_OWNER_NETWORK_LABEL }, ...sortedPractices]
    : sortedPractices
}

export function shouldShowOpsOwnerFilter(
  options: readonly OpsOwnerOption[],
  context?: OpsListContext,
): boolean {
  return !isOwnerScopedByContext(context) && options.length > 1
}

export function resolveEffectiveOwnerFilter(
  selected: string,
  options: readonly OpsOwnerOption[],
): string {
  if (selected === OPS_OWNER_ALL) return OPS_OWNER_ALL
  return options.some((opt) => opt.value === selected) ? selected : OPS_OWNER_ALL
}

export function matchesOpsOwnerFilter(row: OpsOwnerRow, ownerFilter: string): boolean {
  if (ownerFilter === OPS_OWNER_ALL) return true
  return opsOwnerKey(row) === ownerFilter
}
