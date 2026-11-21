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
  marketingSupportListWebhookPreviewRequestSchema,
  marketingSupportListWebhookPreviewResponseSchema,
  marketingSupportListWebhookSendRequestSchema,
  marketingSupportListWebhookSendResponseSchema,
  marketingSupportListWebhookWriteSchema,
  marketingSupportListBulkActivateRequestSchema,
  marketingSupportListDeliveryListResponseSchema,
  marketingSupportListDownloadInviteRequestSchema,
  marketingSupportListDownloadIssueResponseSchema,
  marketingSupportListDownloadStatusSchema,
  marketingSupportListDownloadListResponseSchema,
  marketingGuestRunsResponseSchema,
  marketingGuestDownloadSelectionSchema,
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
export type MarketingSupportListWebhookWrite = z.output<
  typeof marketingSupportListWebhookWriteSchema
>
export type MarketingSupportListWebhookSendRequest = z.output<
  typeof marketingSupportListWebhookSendRequestSchema
>
export type MarketingSupportListWebhookSendResponse = z.output<
  typeof marketingSupportListWebhookSendResponseSchema
>
export type MarketingSupportListWebhookPreviewRequest = z.output<
  typeof marketingSupportListWebhookPreviewRequestSchema
>
export type MarketingSupportListWebhookPreviewResponse = z.output<
  typeof marketingSupportListWebhookPreviewResponseSchema
>
export type MarketingSupportListBulkActivateRequest = z.output<
  typeof marketingSupportListBulkActivateRequestSchema
>
export type MarketingSupportListDownloadStatus = z.output<
  typeof marketingSupportListDownloadStatusSchema
>
export type MarketingSupportListDownloadInviteRequest = z.output<
  typeof marketingSupportListDownloadInviteRequestSchema
>
export type MarketingSupportListDownloadIssueResponse = z.output<
  typeof marketingSupportListDownloadIssueResponseSchema
>
export type MarketingSupportListDownloadListResponse = z.output<
  typeof marketingSupportListDownloadListResponseSchema
>
export type MarketingSupportListDeliveryListResponse = z.output<
  typeof marketingSupportListDeliveryListResponseSchema
>
export type MarketingGuestRunsResponse = z.output<typeof marketingGuestRunsResponseSchema>
export type MarketingGuestDownloadSelection = z.output<typeof marketingGuestDownloadSelectionSchema>
