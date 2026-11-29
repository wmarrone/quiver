export const ARROW_API_ORIGIN = 'http://localhost:3000'
export const ARROW_SIGN_IN_URL = 'http://localhost:5173/auth/initiate'

export type ArrowViewer = {
  slug: string
  displayName: string
}

export type ArrowMatch = {
  orgSlug: string
  orgName: string
  locationSlug: string
  locationName: string
}

export type ArrowPatient = {
  slug: string
  displayName: string
  dateOfBirth: string | null
  ehrId: string
  orgName: string
}

export type ArrowPatientLookup =
  | { kind: 'absent' }
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'found'; patients: ArrowPatient[] }

export type ArrowView =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'signed_out' }
  | { kind: 'error' }
  | { kind: 'missing_clinic'; viewer: ArrowViewer }
  | { kind: 'not_linked'; viewer: ArrowViewer }
  | { kind: 'no_access'; viewer: ArrowViewer }
  | { kind: 'linked'; viewer: ArrowViewer; matches: ArrowMatch[]; patient: ArrowPatientLookup }

export const ARROW_REFRESH_TYPE = 'quiver-arrow-refresh'

export function parseArrowViewer(body: unknown): ArrowViewer | null {
  if (body == null || typeof body !== 'object') return null
  const principal = (body as { principal?: unknown }).principal
  if (principal == null || typeof principal !== 'object') return null
  const row = principal as { slug?: unknown; firstName?: unknown; lastName?: unknown }
  if (typeof row.slug !== 'string' || row.slug.length === 0) return null
  const first = typeof row.firstName === 'string' ? row.firstName.trim() : ''
  const last = typeof row.lastName === 'string' ? row.lastName.trim() : ''
  const displayName = `${first} ${last}`.trim()
  return { slug: row.slug, displayName: displayName.length > 0 ? displayName : row.slug }
}

export function parseArrowMatches(body: unknown): ArrowMatch[] | null {
  if (body == null || typeof body !== 'object') return null
  const kind = (body as { kind?: unknown }).kind
  if (kind === 'not_linked') return []
  if (kind !== 'linked') return null
  const matches = (body as { matches?: unknown }).matches
  if (!Array.isArray(matches)) return null
  const out: ArrowMatch[] = []
  for (const match of matches) {
    if (match == null || typeof match !== 'object') return null
    const row = match as Record<string, unknown>
    if (
      typeof row.orgSlug !== 'string' ||
      typeof row.orgName !== 'string' ||
      typeof row.locationSlug !== 'string' ||
      typeof row.locationName !== 'string'
    ) {
      return null
    }
    out.push({
      orgSlug: row.orgSlug,
      orgName: row.orgName,
      locationSlug: row.locationSlug,
      locationName: row.locationName,
    })
  }
  return out
}

export function parseExactEhrPatients(body: unknown, ehrId: string): ArrowPatient[] | null {
  if (body == null || typeof body !== 'object') return null
  const items = (body as { items?: unknown }).items
  if (!Array.isArray(items)) return null
  const out: ArrowPatient[] = []
  for (const item of items) {
    if (item == null || typeof item !== 'object') return null
    const row = item as Record<string, unknown>
    if (row.ehrId !== ehrId) continue
    if (typeof row.slug !== 'string') return null
    const display =
      typeof row.displayFullName === 'string' && row.displayFullName.trim().length > 0
        ? row.displayFullName.trim()
        : [row.givenName, row.familyName].filter((part) => typeof part === 'string').join(' ')
    out.push({
      slug: row.slug,
      displayName: display.length > 0 ? display : row.slug,
      dateOfBirth: typeof row.dateOfBirth === 'string' ? row.dateOfBirth : null,
      ehrId,
      orgName: '',
    })
  }
  return out
}
