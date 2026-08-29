export type LocationStreetLines = {
  addressLine1: string | null
  addressLine2: string | null
}

/** Join street 1/2 for location list tables; `'—'` when both lines are empty. */
export function formatLocationStreet(loc: LocationStreetLines): string {
  const street = [loc.addressLine1, loc.addressLine2]
    .filter((p) => p != null && p.trim().length > 0)
    .join(', ')
  return street.length > 0 ? street : '—'
}
