export type SunoSidecarLastSyncStatus = 'succeeded' | 'partial' | 'failed' | null

/** One Quiver org/location match for a Suno EHR clinic id. */
export type SunoSidecarClinicMatch = {
  orgSlug: string
  orgName: string
  locationSlug: string
  locationName: string
  /** ISO-8601 instant of the last clean full sync for this org; null if never synced or failed/partial. */
  lastSyncAt?: string | null
  /** Last recorded EHR sync status for this org; null if never synced. */
  lastSyncStatus?: SunoSidecarLastSyncStatus
}

/** Wire response for `GET /api/suno/sidecar/clinic` (200 OK). */
export type SunoSidecarClinicResponse =
  | { kind: 'not_linked' }
  | { kind: 'linked'; matches: SunoSidecarClinicMatch[] }
