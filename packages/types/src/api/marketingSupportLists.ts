import type { z } from 'zod'
import type {
  createMarketingSupportListRequestSchema,
  marketingSupportListActivateRequestSchema,
  marketingSupportListColumnsResponseSchema,
  marketingSupportListCriteriaSchema,
  marketingSupportListDetailSchema,
  marketingSupportListListResponseSchema,
  marketingSupportListMembershipItemSchema,
  marketingSupportListMembershipListResponseSchema,
  marketingSupportListPreviewRequestSchema,
  marketingSupportListPreviewResponseSchema,
  marketingSupportListPreviewSampleSchema,
  marketingSupportListRunItemSchema,
  marketingSupportListRunListResponseSchema,
  marketingSupportListRunRequestSchema,
  marketingSupportListRunResponseSchema,
  marketingSupportListSummarySchema,
  patchMarketingSupportListRequestSchema,
} from '../schemas/marketingSupportLists.js'

export type MarketingSupportListCriteria = z.output<typeof marketingSupportListCriteriaSchema>
export type CreateMarketingSupportListRequest = z.output<
  typeof createMarketingSupportListRequestSchema
>
export type PatchMarketingSupportListRequest = z.output<
  typeof patchMarketingSupportListRequestSchema
>
export type MarketingSupportListPreviewRequest = z.output<
  typeof marketingSupportListPreviewRequestSchema
>
export type MarketingSupportListRunRequest = z.output<typeof marketingSupportListRunRequestSchema>
export type MarketingSupportListActivateRequest = z.output<
  typeof marketingSupportListActivateRequestSchema
>
export type MarketingSupportListPreviewSample = z.output<
  typeof marketingSupportListPreviewSampleSchema
>
export type MarketingSupportListPreviewResponse = z.output<
  typeof marketingSupportListPreviewResponseSchema
>
export type MarketingSupportListSummary = z.output<typeof marketingSupportListSummarySchema>
export type MarketingSupportListListResponse = z.output<
  typeof marketingSupportListListResponseSchema
>
export type MarketingSupportListDetail = z.output<typeof marketingSupportListDetailSchema>
export type MarketingSupportListMembershipItem = z.output<
  typeof marketingSupportListMembershipItemSchema
>
export type MarketingSupportListMembershipListResponse = z.output<
  typeof marketingSupportListMembershipListResponseSchema
>
export type MarketingSupportListRunItem = z.output<typeof marketingSupportListRunItemSchema>
export type MarketingSupportListRunListResponse = z.output<
  typeof marketingSupportListRunListResponseSchema
>
export type MarketingSupportListRunResponse = z.output<typeof marketingSupportListRunResponseSchema>
export type MarketingSupportListColumnsResponse = z.output<
  typeof marketingSupportListColumnsResponseSchema
>
