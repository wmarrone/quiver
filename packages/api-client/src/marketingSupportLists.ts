import {
  marketingSupportListColumnsResponseSchema,
  marketingSupportListDetailSchema,
  marketingSupportListListResponseSchema,
  marketingSupportListMembershipListResponseSchema,
  marketingSupportListPreviewResponseSchema,
  marketingSupportListRunListResponseSchema,
  marketingSupportListRunResponseSchema,
  type CreateMarketingSupportListRequest,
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
  ): Promise<MarketingSupportListPreviewResponse>
  previewSaved(
    slug: string,
    body: MarketingSupportListPreviewRequest,
    xOrgContext?: string,
  ): Promise<MarketingSupportListPreviewResponse>
  run(
    slug: string,
    evaluationAt?: string,
    xOrgContext?: string,
  ): Promise<MarketingSupportListRunResponse>
  listMemberships(
    slug: string,
    query: { page?: number; limit?: number },
    xOrgContext?: string,
  ): Promise<MarketingSupportListMembershipListResponse>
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
    async preview(body, xOrgContext) {
      const data = await client.request<unknown>('POST', '/api/marketing/support-lists/preview', {
        ...ctx(xOrgContext),
        body,
      })
      return parseWithSchema(
        marketingSupportListPreviewResponseSchema,
        data,
        'marketing.supportLists.preview',
      )
    },
    async previewSaved(slug, body, xOrgContext) {
      const data = await client.request<unknown>(
        'POST',
        `/api/marketing/support-lists/${encodeURIComponent(slug)}/preview`,
        { ...ctx(xOrgContext), body },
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
        `${slug}.membership.csv`,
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
