/** One Quiver org/location match for a Suno EHR clinic id. */
export type SunoSidecarClinicMatch = {
  orgSlug: string
  orgName: string
  locationSlug: string
  locationName: string
}

/** Wire response for `GET /api/suno/sidecar/clinic` (200 OK). */
export type SunoSidecarClinicResponse =
  | { kind: 'not_linked' }
  | { kind: 'linked'; matches: SunoSidecarClinicMatch[] }
