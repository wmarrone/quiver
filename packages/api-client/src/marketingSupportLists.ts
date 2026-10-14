import {
  listFilename,
  marketingSupportListColumnsResponseSchema,
  marketingSupportListDetailSchema,
  marketingSupportListListResponseSchema,
  marketingSupportListMembershipListResponseSchema,
  marketingSupportListPreviewResponseSchema,
  marketingSupportListRunListResponseSchema,
  marketingSupportListDeliveryListResponseSchema,
  marketingSupportListDownloadIssueResponseSchema,
  marketingSupportListDownloadListResponseSchema,
  marketingSupportListRunResponseSchema,
  marketingSupportListWebhookPreviewResponseSchema,
  marketingSupportListWebhookSendResponseSchema,
  type CreateMarketingSupportListRequest,
  type MarketingSupportListBulkActivateRequest,
  type MarketingSupportListDeliveryListResponse,
  type MarketingSupportListDownloadInviteRequest,
  type MarketingSupportListDownloadIssueResponse,
  type MarketingSupportListDownloadListResponse,
  type MarketingSupportListWebhookPreviewRequest,
  type MarketingSupportListWebhookSendRequest,
  type MarketingSupportListWebhookSendResponse,
  type MarketingSupportListActivateRequest,
  type MarketingSupportListColumnsResponse,
  type MarketingSupportListCriteria,
  type MarketingSupportListDetail,
  type MarketingSupportListListResponse,
  type MarketingSupportListMembershipListResponse,
  type MarketingSupportListPreviewRequest,
  type MarketingSupportListPreviewResponse,
  type MarketingSupportListRunListResponse,
  type MarketingSupportListRunResponse,
  type PatchMarketingSupportListRequest,
} from '@quiver/types'
import { fetchBinaryDownload, type BinaryDownload } from './binaryDownload.js'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type MarketingSupportListsApi = {
  list(xOrgContext?: string): Promise<MarketingSupportListListResponse>
  create(
    body: CreateMarketingSupportListRequest,
    xOrgContext?: string,
  ): Promise<MarketingSupportListDetail>
  get(slug: string, xOrgContext?: string): Promise<MarketingSupportListDetail>
  update(
    slug: string,
    body: PatchMarketingSupportListRequest,
    xOrgContext?: string,
  ): Promise<MarketingSupportListDetail>
  preview(
    body: MarketingSupportListPreviewRequest,
    xOrgContext?: string,
    signal?: AbortSignal,
  ): Promise<MarketingSupportListPreviewResponse>
  previewSaved(
    slug: string,
    body: MarketingSupportListPreviewRequest,
    xOrgContext?: string,
    signal?: AbortSignal,
  ): Promise<MarketingSupportListPreviewResponse>
  run(
    slug: string,
    evaluationAt?: string,
    xOrgContext?: string,
  ): Promise<MarketingSupportListRunResponse>
  listMemberships(
    slug: string,
    query: { page?: number; limit?: number; q?: string },
    xOrgContext?: string,
  ): Promise<MarketingSupportListMembershipListResponse>
  duplicate(slug: string, xOrgContext?: string): Promise<MarketingSupportListDetail>
  bulkActivate(
    slug: string,
    body: MarketingSupportListBulkActivateRequest,
    xOrgContext?: string,
  ): Promise<{ updated: number }>
  sendWebhook(
    slug: string,
    body: MarketingSupportListWebhookSendRequest,
    xOrgContext?: string,
  ): Promise<MarketingSupportListWebhookSendResponse>
  previewWebhook(
    body: MarketingSupportListWebhookPreviewRequest,
    xOrgContext?: string,
  ): Promise<{ body: string }>
  listDeliveries(
    slug: string,
    xOrgContext?: string,
  ): Promise<MarketingSupportListDeliveryListResponse>
  issueDownload(
    slug: string,
    body: MarketingSupportListDownloadInviteRequest,
    xOrgContext?: string,
  ): Promise<MarketingSupportListDownloadIssueResponse>
  listDownloads(
    slug: string,
    xOrgContext?: string,
  ): Promise<MarketingSupportListDownloadListResponse>
  revokeDownload(slug: string, grantSlug: string, xOrgContext?: string): Promise<void>
  downloadMembershipCsv(slug: string, xOrgContext?: string): Promise<BinaryDownload>
  activate(
    slug: string,
    memberSlug: string,
    body: MarketingSupportListActivateRequest,
    xOrgContext?: string,
  ): Promise<{ slug: string; activatedAt: string; activationChannel: string | null }>
  listRuns(slug: string, xOrgContext?: string): Promise<MarketingSupportListRunListResponse>
  columns(xOrgContext?: string): Promise<MarketingSupportListColumnsResponse>
}

export function createMarketingSupportListsApi(client: ApiRequester): MarketingSupportListsApi {
  return {
    async list(xOrgContext) {
      const data = await client.request<unknown>(
        'GET',
        '/api/marketing/support-lists',
        ctx(xOrgContext),
      )
      return parseWithSchema(
        marketingSupportListListResponseSchema,
        data,
        'marketing.supportLists.list',
      )
    },
    async create(body, xOrgContext) {
      const data = await client.request<unknown>('POST', '/api/marketing/support-lists', {
        ...ctx(xOrgContext),
        body,
      })
      return parseWithSchema(
        marketingSupportListDetailSchema,
        data,
        'marketing.supportLists.create',
      )
    },
    async get(slug, xOrgContext) {
      const data = await client.request<unknown>(
        'GET',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
      return parseWithSchema(marketingSupportListDetailSchema, data, 'marketing.supportLists.get')
    },
    async update(slug, body, xOrgContext) {
      const data = await client.request<unknown>(
        'PATCH',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
      return parseWithSchema(
        marketingSupportListDetailSchema,
        data,
        'marketing.supportLists.update',
      )
    },
    async preview(body, xOrgContext, signal) {
      const data = await client.request<unknown>('POST', '/api/marketing/support-lists/preview', {
        ...ctx(xOrgContext),
        body,
        signal,
      })
      return parseWithSchema(
        marketingSupportListPreviewResponseSchema,
        data,
        'marketing.supportLists.preview',
      )
    },
    async previewSaved(slug, body, xOrgContext, signal) {
      const data = await client.request<unknown>(
        'POST',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/preview`,
        { ...ctx(xOrgContext), body, signal },
      )
      return parseWithSchema(
        marketingSupportListPreviewResponseSchema,
        data,
        'marketing.supportLists.previewSaved',
      )
    },
    async run(slug, evaluationAt, xOrgContext) {
      const data = await client.request<unknown>(
        'POST',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/run`,
        { ...ctx(xOrgContext), body: evaluationAt != null ? { evaluationAt } : {} },
      )
      return parseWithSchema(
        marketingSupportListRunResponseSchema,
        data,
        'marketing.supportLists.run',
      )
    },
    async listMemberships(slug, query, xOrgContext) {
      const data = await client.request<unknown>(
        'GET',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/memberships`,
        {
          ...ctx(xOrgContext),
          query: {
            ...(query.page != null ? { page: query.page } : {}),
            ...(query.limit != null ? { limit: query.limit } : {}),
            ...(query.q != null && query.q.length > 0 ? { q: query.q } : {}),
          },
        },
      )
      return parseWithSchema(
        marketingSupportListMembershipListResponseSchema,
        data,
        'marketing.supportLists.memberships',
      )
    },
    downloadMembershipCsv(slug, xOrgContext) {
      return fetchBinaryDownload(
        client,
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/membership.csv`,
        listFilename('', new Date()),
        xOrgContext,
      )
    },
    async activate(slug, memberSlug, body, xOrgContext) {
      return client.request(
        'POST',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/memberships/${encodeURIComponent(memberSlug)}/activate`,
        { ...ctx(xOrgContext), body },
      )
    },
    async listRuns(slug, xOrgContext) {
      const data = await client.request<unknown>(
        'GET',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/runs`,
        ctx(xOrgContext),
      )
      return parseWithSchema(
        marketingSupportListRunListResponseSchema,
        data,
        'marketing.supportLists.runs',
      )
    },
    async duplicate(slug, xOrgContext) {
      const data = await client.request<unknown>(
        'POST',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/duplicate`,
        ctx(xOrgContext),
      )
      return parseWithSchema(
        marketingSupportListDetailSchema,
        data,
        'marketing.supportLists.duplicate',
      )
    },
    async bulkActivate(slug, body, xOrgContext) {
      return client.request(
        'POST',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/memberships/activate`,
        { ...ctx(xOrgContext), body },
      )
    },
    async sendWebhook(slug, body, xOrgContext) {
      const data = await client.request<unknown>(
        'POST',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/webhook/send`,
        { ...ctx(xOrgContext), body },
      )
      return parseWithSchema(
        marketingSupportListWebhookSendResponseSchema,
        data,
        'marketing.supportLists.sendWebhook',
      )
    },
    async previewWebhook(body, xOrgContext) {
      const data = await client.request<unknown>(
        'POST',
        '/api/marketing/support-lists/webhook-preview',
        { ...ctx(xOrgContext), body },
      )
      return parseWithSchema(
        marketingSupportListWebhookPreviewResponseSchema,
        data,
        'marketing.supportLists.previewWebhook',
      )
    },
    async listDeliveries(slug, xOrgContext) {
      const data = await client.request<unknown>(
        'GET',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/deliveries`,
        ctx(xOrgContext),
      )
      return parseWithSchema(
        marketingSupportListDeliveryListResponseSchema,
        data,
        'marketing.supportLists.deliveries',
      )
    },
    async issueDownload(slug, body, xOrgContext) {
      const data = await client.request<unknown>(
        'POST',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/downloads`,
        { ...ctx(xOrgContext), body },
      )
      return parseWithSchema(
        marketingSupportListDownloadIssueResponseSchema,
        data,
        'marketing.supportLists.issueDownload',
      )
    },
    async listDownloads(slug, xOrgContext) {
      const data = await client.request<unknown>(
        'GET',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/downloads`,
        ctx(xOrgContext),
      )
      return parseWithSchema(
        marketingSupportListDownloadListResponseSchema,
        data,
        'marketing.supportLists.downloads',
      )
    },
    async revokeDownload(slug, grantSlug, xOrgContext) {
      await client.request(
        'POST',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/downloads/${encodeURIComponent(grantSlug)}/revoke`,
        ctx(xOrgContext),
      )
    },
    async columns(xOrgContext) {
      const data = await client.request<unknown>(
        'GET',
        '/api/marketing/support-lists/columns',
        ctx(xOrgContext),
      )
      return parseWithSchema(
        marketingSupportListColumnsResponseSchema,
        data,
        'marketing.supportLists.columns',
      )
    },
  }
}

export type { MarketingSupportListCriteria }
