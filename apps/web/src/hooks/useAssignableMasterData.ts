import { useQuery } from '@tanstack/react-query'
import type { AssignableMasterDataResponse } from '@quiver/types'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useOrgContext } from '@/hooks/useOrgContext'

/**
 * Where a vendor or contact picker gets its options when it edits a record, rather than
 * the caller's own directory.
 * - `record`: a contract or license, keyed by its owner (a practice, or network-wide).
 * - `profile`: an operational profile; no `ownerPracticeSlug` means the caller's own.
 */
export type AssignableSource =
  | { kind: 'record'; ownerPracticeSlug?: string; networkWide?: true }
  | { kind: 'profile'; ownerPracticeSlug?: string }

export const ASSIGNABLE_MASTER_DATA_KEY = 'assignableMasterData'

/**
 * Picker source for a contract or license form from its scope and owner fields.
 * Undefined while a caller with child practices has not chosen an owner yet.
 */
export function recordOwnerSource(
  networkWide: boolean,
  ownerPracticeSlug: string,
  practices: readonly { isSelf: boolean }[] | undefined,
): AssignableSource | undefined {
  const owner = ownerPracticeSlug.trim()
  if (networkWide) return { kind: 'record', networkWide: true }
  if (owner.length > 0) return { kind: 'record', ownerPracticeSlug: owner }
  if (practices == null || practices.some((p) => !p.isSelf)) return undefined
  return { kind: 'record' }
}

/** Whether the form's owner differs from the stored record's. A create always counts. */
export function recordOwnerChanged(
  record: { scope: string; ownerOrgSlug: string } | null | undefined,
  networkWide: boolean,
  ownerPracticeSlug: string,
): boolean {
  if (record == null) return true
  if (networkWide !== (record.scope === 'network')) return true
  return !networkWide && ownerPracticeSlug.trim() !== record.ownerOrgSlug
}

/**
 * True when a picked slug is not offered for the form's current owner. Only meaningful
 * after the owner changed: an unchanged record keeps its current (possibly deactivated or
 * legacy) assignment even though the picker does not list it.
 */
export function isOutsideOwnerList(
  query: { data?: AssignableMasterDataResponse; isFetching: boolean },
  list: 'vendors' | 'contacts',
  slug: string | null | undefined,
): boolean {
  if (slug == null || slug.length === 0 || query.data == null || query.isFetching) return false
  return !query.data[list].some((row) => row.slug === slug)
}

/** Owner-scoped picker options. Disabled when `source` is undefined. */
export function useAssignableMasterData(source: AssignableSource | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: [ASSIGNABLE_MASTER_DATA_KEY, source ?? null, xOrgContext ?? null],
    queryFn: () => {
      if (source?.kind === 'profile') {
        return client.orgProfile.assignableContacts(
          source.ownerPracticeSlug != null ? { ownerPracticeSlug: source.ownerPracticeSlug } : {},
          xOrgContext,
        )
      }
      return client.opsScope.assignableMasterData(
        source?.networkWide === true
          ? { networkWide: true }
          : source?.ownerPracticeSlug != null
            ? { ownerPracticeSlug: source.ownerPracticeSlug }
            : {},
        xOrgContext,
      )
    },
    enabled: source != null,
    retry: false,
  })
}
