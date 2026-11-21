export type SunoSidecarClinicMatch = {
  orgSlug: string
  orgName: string
  locationSlug: string
  locationName: string
}

export type SunoSidecarClinicLink = SunoSidecarClinicMatch & {
  orgId: number
  accessible: boolean
}

export type SunoSidecarClinicDecision =
  | { kind: 'not_linked' }
  | { kind: 'no_access' }
  | { kind: 'linked'; matches: SunoSidecarClinicMatch[] }

/** Org access is the gate. A Suno clinic id the caller cannot open is no_access, not a link. */
export function classifySunoSidecarClinicLinks(
  links: readonly SunoSidecarClinicLink[],
): SunoSidecarClinicDecision {
  if (links.length === 0) return { kind: 'not_linked' }
  const matches = links
    .filter((link) => link.accessible)
    .map(({ orgSlug, orgName, locationSlug, locationName }) => ({
      orgSlug,
      orgName,
      locationSlug,
      locationName,
    }))
  if (matches.length === 0) return { kind: 'no_access' }
  return { kind: 'linked', matches }
}
