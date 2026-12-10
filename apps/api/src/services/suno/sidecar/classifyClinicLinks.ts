import type {
  SunoSidecarClinicMatch,
  SunoSidecarClinicResponse,
  SunoSidecarLastSyncStatus,
} from '@quiver/types'

export type { SunoSidecarClinicMatch, SunoSidecarClinicResponse, SunoSidecarLastSyncStatus }

export type SunoSidecarClinicLink = SunoSidecarClinicMatch & {
  orgId: number
  accessible: boolean
}

export type SunoSidecarClinicDecision = SunoSidecarClinicResponse | { kind: 'no_access' }

export function normalizeClinicLastSync(
  row: { lastSyncAt: Date | null; lastSyncStatus: string | null } | undefined,
): { lastSyncAt: string | null; lastSyncStatus: SunoSidecarLastSyncStatus } {
  if (row == null || row.lastSyncStatus == null) {
    return { lastSyncAt: null, lastSyncStatus: null }
  }
  if (row.lastSyncStatus === 'succeeded') {
    if (row.lastSyncAt != null && !Number.isNaN(row.lastSyncAt.getTime())) {
      return { lastSyncAt: row.lastSyncAt.toISOString(), lastSyncStatus: 'succeeded' }
    }
    return { lastSyncAt: null, lastSyncStatus: null }
  }
  if (row.lastSyncStatus === 'partial') {
    return { lastSyncAt: null, lastSyncStatus: 'partial' }
  }
  return { lastSyncAt: null, lastSyncStatus: 'failed' }
}

/** Org access is the gate. A Suno clinic id the caller cannot open is no_access, not a link. */
export function classifySunoSidecarClinicLinks(
  links: readonly SunoSidecarClinicLink[],
): SunoSidecarClinicDecision {
  if (links.length === 0) return { kind: 'not_linked' }
  const matches = links
    .filter((link) => link.accessible)
    .map(({ orgSlug, orgName, locationSlug, locationName, lastSyncAt, lastSyncStatus }) => ({
      orgSlug,
      orgName,
      locationSlug,
      locationName,
      lastSyncAt: lastSyncAt ?? null,
      lastSyncStatus: lastSyncStatus ?? null,
    }))
  if (matches.length === 0) return { kind: 'no_access' }
  return { kind: 'linked', matches }
}
