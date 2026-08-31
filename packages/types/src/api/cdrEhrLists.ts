/** HTTP API DTOs for `GET /api/cdr/ehr-lists`. Slug is the public handle — no numeric id. */

export type CdrEhrListTagRow = {
  slug: string
  name: string
  ehrId: string | null
  color: string | null
  tooltip: string | null
  tagType: string | null
  verified: boolean
  deactivatedAt: string | null
}

export type CdrEhrListManagedCarePlanRow = {
  slug: string
  name: string
  ehrId: string | null
  managedCareProviderEhrId: string | null
  managedCareProviderName: string | null
  deactivatedAt: string | null
}

export type CdrEhrListReferralSourceRow = {
  slug: string
  name: string
  ehrId: string | null
  parentEhrId: string | null
  /** Display convenience: name of the same-org row whose `ehrId` is `parentEhrId`. */
  parentName: string | null
  deactivatedAt: string | null
}

export type CdrEhrListsResponse = {
  tags: readonly CdrEhrListTagRow[]
  managedCarePlans: readonly CdrEhrListManagedCarePlanRow[]
  referralSources: readonly CdrEhrListReferralSourceRow[]
}
