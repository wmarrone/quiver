import type { SageBillingKind } from '../sunoFeed.js'

export type SageExportAllowlistEntry = {
  orgSlug: string
  orgName: string
  ehrPracticeId: string | null
  /** False when missing Suno practice id, unclaimed, or the practice id has duplicate claims. */
  publishable: boolean
}

export type SageExportAllowlistResponse = {
  entries: SageExportAllowlistEntry[]
}

export type PutSageExportAllowlistRequest = {
  orgSlugs: string[]
}

export type SageExportPublishRow = {
  slug: string
  nightKey: string
  kind: SageBillingKind
  outboundKey: string
  sourceFingerprint: string
  rowCount: number
  publishedAt: string
  status: 'ok' | 'failed'
}

export type SageExportPublishListResponse = {
  publishes: SageExportPublishRow[]
}
