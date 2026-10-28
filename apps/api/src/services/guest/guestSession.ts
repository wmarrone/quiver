import { slugField } from '@quiver/types'
import type { GuestPrincipal } from '../../types/guestPrincipal'

const MAX_MARKETING_GRANTS = 16
const DENIED_MARKETING_GRANT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export type MarketingGuestGrantEntry = {
  grantId: number
  grantSlug: string
  ownerOrgId: number
  verifiedAt?: string
}

export type MarketingGuestGrantMap = Record<string, MarketingGuestGrantEntry>

export type MarketingGuestSessionFields = {
  guestPurpose?: 'workflow' | 'marketing_support_list'
  marketingGrants?: MarketingGuestGrantMap
  ownerOrgId?: number
  verifiedAt?: string
  guestGrantId?: number
  workflowAssignmentId?: number
  kiosk?: boolean
}

type MarketingGuestView = {
  grantId: number
  grantSlug: string
  ownerOrgId: number
  verifiedAt: Date | null
}

export function isGuestVerified(principal: GuestPrincipal): boolean {
  return principal.verifiedAt != null
}

export function guestPrincipalFromSession(session: {
  guestGrantId?: number
  workflowAssignmentId?: number
  ownerOrgId?: number
  verifiedAt?: string
  kiosk?: boolean
}): GuestPrincipal | null {
  if (
    session.guestGrantId == null ||
    session.workflowAssignmentId == null ||
    session.ownerOrgId == null
  ) {
    return null
  }
  return {
    grantId: session.guestGrantId,
    assignmentId: session.workflowAssignmentId,
    ownerOrgId: session.ownerOrgId,
    verifiedAt: session.verifiedAt != null ? new Date(session.verifiedAt) : null,
    kiosk: session.kiosk === true,
  }
}

export function writeGuestSession(
  session: MarketingGuestSessionFields,
  principal: GuestPrincipal,
): void {
  session.guestGrantId = principal.grantId
  session.workflowAssignmentId = principal.assignmentId
  session.ownerOrgId = principal.ownerOrgId
  session.verifiedAt = principal.verifiedAt?.toISOString()
  session.kiosk = principal.kiosk
  clearMarketingGuestSlots(session)
}

export function snapshotMarketingGuestGrants(
  session: MarketingGuestSessionFields,
): MarketingGuestGrantMap | null {
  if (session.guestPurpose !== 'marketing_support_list') return null
  return mapFromEntries(readMarketingGrantEntries(session.marketingGrants))
}

export function writeMarketingGuestSession(
  session: MarketingGuestSessionFields,
  principal: { grantId: number; grantSlug: string; ownerOrgId: number; verifiedAt: Date | null },
): void {
  delete session.guestGrantId
  delete session.workflowAssignmentId
  delete session.kiosk
  delete session.ownerOrgId
  delete session.verifiedAt
  deleteLegacyMarketingSlots(session)
  session.guestPurpose = 'marketing_support_list'
  const entries = readMarketingGrantEntries(session.marketingGrants).filter(
    ([key]) => key !== principal.grantSlug,
  )
  const entry = entryFromPrincipal(principal)
  if (entry != null) entries.push([entry.grantSlug, entry])
  session.marketingGrants = mapFromEntries(entries)
}

export function marketingGuestFromSession(
  session: MarketingGuestSessionFields,
  grantSlug: string,
): MarketingGuestView | null {
  if (session.guestPurpose !== 'marketing_support_list') return null
  if (!isReadableMarketingGrantKey(grantSlug)) return null
  const found = readMarketingGrantEntries(session.marketingGrants).find(
    ([key]) => key === grantSlug,
  )
  if (found == null) return null
  return {
    grantId: found[1].grantId,
    grantSlug: found[1].grantSlug,
    ownerOrgId: found[1].ownerOrgId,
    verifiedAt: verifiedAtFromStored(found[1].verifiedAt),
  }
}

export function clearGuestSession(session: MarketingGuestSessionFields): void {
  delete session.guestGrantId
  delete session.workflowAssignmentId
  delete session.ownerOrgId
  delete session.verifiedAt
  delete session.kiosk
  clearMarketingGuestSlots(session)
}

function clearMarketingGuestSlots(session: MarketingGuestSessionFields): void {
  delete session.guestPurpose
  delete session.marketingGrants
  deleteLegacyMarketingSlots(session)
}

function deleteLegacyMarketingSlots(session: object): void {
  const legacy = session as { marketingGrantId?: number; marketingGrantSlug?: string }
  delete legacy.marketingGrantId
  delete legacy.marketingGrantSlug
}

function isDeniedMarketingGrantKey(key: string): boolean {
  return DENIED_MARKETING_GRANT_KEYS.has(key)
}

function isReadableMarketingGrantKey(key: string): boolean {
  return !isDeniedMarketingGrantKey(key) && slugField.safeParse(key).success
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function isMarketingGrantEntry(key: string, value: unknown): value is MarketingGuestGrantEntry {
  if (!isReadableMarketingGrantKey(key)) return false
  if (typeof value !== 'object' || value == null) return false
  const row = value as Record<string, unknown>
  if (!isPositiveInteger(row.grantId) || !isPositiveInteger(row.ownerOrgId)) return false
  if (row.grantSlug !== key) return false
  if (row.verifiedAt !== undefined && typeof row.verifiedAt !== 'string') return false
  return true
}

function copyMarketingGrantEntry(entry: MarketingGuestGrantEntry): MarketingGuestGrantEntry {
  const copy: MarketingGuestGrantEntry = {
    grantId: entry.grantId,
    grantSlug: entry.grantSlug,
    ownerOrgId: entry.ownerOrgId,
  }
  if (typeof entry.verifiedAt === 'string') copy.verifiedAt = entry.verifiedAt
  return copy
}

function readMarketingGrantEntries(map: unknown): Array<[string, MarketingGuestGrantEntry]> {
  if (typeof map !== 'object' || map == null) return []
  const descriptors = Object.getOwnPropertyDescriptors(map)
  const entries: Array<[string, MarketingGuestGrantEntry]> = []
  for (const key of Object.keys(descriptors)) {
    const descriptor = descriptors[key]
    if (descriptor == null) continue
    if (descriptor.get != null || !('value' in descriptor)) continue
    if (!isMarketingGrantEntry(key, descriptor.value)) continue
    entries.push([key, copyMarketingGrantEntry(descriptor.value)])
  }
  return entries
}

function entryFromPrincipal(principal: {
  grantId: number
  grantSlug: string
  ownerOrgId: number
  verifiedAt: Date | null
}): MarketingGuestGrantEntry | null {
  const candidate: MarketingGuestGrantEntry = {
    grantId: principal.grantId,
    grantSlug: principal.grantSlug,
    ownerOrgId: principal.ownerOrgId,
  }
  if (principal.verifiedAt != null) candidate.verifiedAt = principal.verifiedAt.toISOString()
  if (!isMarketingGrantEntry(principal.grantSlug, candidate)) return null
  return candidate
}

function mapFromEntries(
  entries: Array<[string, MarketingGuestGrantEntry]>,
): MarketingGuestGrantMap {
  const start = entries.length > MAX_MARKETING_GRANTS ? entries.length - MAX_MARKETING_GRANTS : 0
  const map: MarketingGuestGrantMap = Object.create(null)
  for (const pair of entries.slice(start)) {
    map[pair[0]] = pair[1]
  }
  return map
}

function verifiedAtFromStored(raw: string | undefined): Date | null {
  if (raw == null) return null
  const parsed = new Date(raw)
  return Number.isFinite(parsed.getTime()) ? parsed : null
}
