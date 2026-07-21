import type { CdrEhrUserResponse, UserResponse } from '@quiver/types'

export type UnifiedRosterKind = 'linked' | 'quiver_only' | 'ehr_only'

export type UnifiedRosterRow = {
  key: string
  email: string | null
  displayName: string
  quiverUser: UserResponse | null
  ehrUser: CdrEhrUserResponse | null
  kind: UnifiedRosterKind
}

function normalizeEmail(email: string | null | undefined): string | null {
  if (email == null) {
    return null
  }
  const trimmed = email.trim().toLowerCase()
  return trimmed.length > 0 ? trimmed : null
}

function displayNameFromQuiver(user: UserResponse): string {
  const composed = [user.firstName, user.lastName].filter(Boolean).join(' ')
  return composed || user.email || '—'
}

function displayNameFromEhr(user: CdrEhrUserResponse): string {
  const composed = [user.givenName, user.familyName].filter(Boolean).join(' ')
  return user.fullName ?? (composed || '—')
}

export function buildUnifiedUserRoster(
  quiverUsers: UserResponse[],
  ehrUsers: CdrEhrUserResponse[],
): UnifiedRosterRow[] {
  const ehrBySlug = new Map<string, CdrEhrUserResponse>()
  const ehrByEmail = new Map<string, CdrEhrUserResponse[]>()
  const unmatchedEhr: CdrEhrUserResponse[] = []

  for (const ehrUser of ehrUsers) {
    ehrBySlug.set(ehrUser.slug, ehrUser)
    const email = normalizeEmail(ehrUser.email)
    if (email == null) {
      unmatchedEhr.push(ehrUser)
      continue
    }
    const bucket = ehrByEmail.get(email) ?? []
    bucket.push(ehrUser)
    ehrByEmail.set(email, bucket)
  }

  const rows: UnifiedRosterRow[] = []
  const matchedEhrIds = new Set<number>()

  for (const quiverUser of quiverUsers) {
    // Prefer explicit membership link (works for emailless EHR-derived users).
    let ehrUser: CdrEhrUserResponse | null =
      quiverUser.ehrUserSlug != null ? (ehrBySlug.get(quiverUser.ehrUserSlug) ?? null) : null
    if (ehrUser == null) {
      const email = normalizeEmail(quiverUser.email)
      const ehrMatches = email != null ? (ehrByEmail.get(email) ?? []) : []
      ehrUser = ehrMatches[0] ?? null
    }
    if (ehrUser != null) {
      matchedEhrIds.add(ehrUser.id)
    }

    const email = normalizeEmail(quiverUser.email) ?? normalizeEmail(ehrUser?.email)
    rows.push({
      key: ehrUser != null ? `linked-${quiverUser.id}-${ehrUser.id}` : `quiver-${quiverUser.id}`,
      email: email ?? quiverUser.email,
      displayName:
        ehrUser != null && ehrUser.fullName != null
          ? displayNameFromEhr(ehrUser)
          : displayNameFromQuiver(quiverUser),
      quiverUser,
      ehrUser,
      kind: ehrUser != null ? 'linked' : 'quiver_only',
    })
  }

  for (const [email, matches] of ehrByEmail) {
    for (const ehrUser of matches) {
      if (matchedEhrIds.has(ehrUser.id)) {
        continue
      }
      rows.push({
        key: `ehr-${ehrUser.id}`,
        email,
        displayName: displayNameFromEhr(ehrUser),
        quiverUser: null,
        ehrUser,
        kind: 'ehr_only',
      })
    }
  }

  for (const ehrUser of unmatchedEhr) {
    if (matchedEhrIds.has(ehrUser.id)) {
      continue
    }
    rows.push({
      key: `ehr-${ehrUser.slug}`,
      email: null,
      displayName: displayNameFromEhr(ehrUser),
      quiverUser: null,
      ehrUser,
      kind: 'ehr_only',
    })
  }

  return rows.sort((a, b) => {
    const nameCmp = a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' })
    if (nameCmp !== 0) {
      return nameCmp
    }
    return a.key.localeCompare(b.key)
  })
}

export function filterUnifiedRosterRows(
  rows: UnifiedRosterRow[],
  filters: {
    search?: string
    source?: 'all' | UnifiedRosterKind
  },
): UnifiedRosterRow[] {
  let out = rows
  const q = filters.search?.trim().toLowerCase()
  if (q != null && q.length > 0) {
    out = out.filter((row) => {
      const email = row.email?.toLowerCase() ?? ''
      const name = row.displayName.toLowerCase()
      return email.includes(q) || name.includes(q)
    })
  }

  if (filters.source != null && filters.source !== 'all') {
    out = out.filter((row) => row.kind === filters.source)
  }

  return out
}
