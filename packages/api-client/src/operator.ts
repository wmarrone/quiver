import {
  operatorOrgStatusResponseSchema,
  operatorOrgsListResponseSchema,
  operatorUsersSearchResponseSchema,
  platformStatusResponseSchema,
  securityEventsListResponseSchema,
  securityEventsSummaryResponseSchema,
  type OperatorOrgStatusResponse,
  type OperatorOrgsListResponse,
  type OperatorUsersSearchResponse,
  type PlatformStatusResponse,
  type SecurityEventsListResponse,
  type SecurityEventsSummaryResponse,
  type SecurityEventsWindow,
} from '@quiver/types'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

export type OperatorOrgsListQuery = {
  q?: string
  type?: number
  status?: 'active' | 'deactivated' | 'all'
  hasEhr?: boolean
  hasNoah?: boolean
  limit?: number
  cursor?: string
}

export type OperatorUsersSearchQuery = {
  q?: string
  status?: 'active' | 'deactivated' | 'all'
  orgSlug?: string
  limit?: number
  cursor?: string
}

export type SecurityEventsSummaryQuery = {
  window?: SecurityEventsWindow
}

export type SecurityEventsListQuery = {
  window?: SecurityEventsWindow
  action?: string
  actorUserSlug?: string
  orgSlug?: string
  channel?: 'browser' | 'assistant' | 'all'
  limit?: number
  cursor?: string
}

export type OperatorApi = {
  /** Wired in web UI (`/admin/status`) and MCP (`get_platform_status`). */
  getStatus(): Promise<PlatformStatusResponse>
  /** API-only / used by MCP (`get_org_status`); no web UI caller yet. */
  getOrgStatus(slug: string): Promise<OperatorOrgStatusResponse>
  /** API-only / used by MCP (`list_admin_records`); no web UI caller yet. */
  listOrgs(query?: OperatorOrgsListQuery): Promise<OperatorOrgsListResponse>
  /** API-only / used by MCP (`list_admin_records`); no web UI caller yet. */
  searchUsers(query?: OperatorUsersSearchQuery): Promise<OperatorUsersSearchResponse>
  /** Wired in web UI (`/admin/status`) and MCP (`get_security_events` summary). */
  getSecurityEventsSummary(
    query?: SecurityEventsSummaryQuery,
  ): Promise<SecurityEventsSummaryResponse>
  /** API-only / used by MCP (`get_security_events` list); no web UI caller yet. */
  listSecurityEvents(query?: SecurityEventsListQuery): Promise<SecurityEventsListResponse>
}

export function createOperatorApi(client: ApiRequester): OperatorApi {
  return {
    async getStatus() {
      const raw = await client.request<unknown>('GET', '/api/operator/status')
      return parseWithSchema(platformStatusResponseSchema, raw, 'PlatformStatusResponse')
    },

    async getOrgStatus(slug) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/operator/orgs/${encodeURIComponent(slug)}/status`,
      )
      return parseWithSchema(operatorOrgStatusResponseSchema, raw, 'OperatorOrgStatusResponse')
    },

    async listOrgs(query) {
      const raw = await client.request<unknown>('GET', '/api/operator/orgs', {
        query: {
          ...(query?.q != null ? { q: query.q } : {}),
          ...(query?.type != null ? { type: query.type } : {}),
          ...(query?.status != null ? { status: query.status } : {}),
          ...(query?.hasEhr != null ? { hasEhr: query.hasEhr } : {}),
          ...(query?.hasNoah != null ? { hasNoah: query.hasNoah } : {}),
          ...(query?.limit != null ? { limit: query.limit } : {}),
          ...(query?.cursor != null ? { cursor: query.cursor } : {}),
        },
      })
      return parseWithSchema(operatorOrgsListResponseSchema, raw, 'OperatorOrgsListResponse')
    },

    async searchUsers(query) {
      const raw = await client.request<unknown>('GET', '/api/operator/users', {
        query: {
          ...(query?.q != null ? { q: query.q } : {}),
          ...(query?.status != null ? { status: query.status } : {}),
          ...(query?.orgSlug != null ? { orgSlug: query.orgSlug } : {}),
          ...(query?.limit != null ? { limit: query.limit } : {}),
          ...(query?.cursor != null ? { cursor: query.cursor } : {}),
        },
      })
      return parseWithSchema(operatorUsersSearchResponseSchema, raw, 'OperatorUsersSearchResponse')
    },

    async getSecurityEventsSummary(query) {
      const raw = await client.request<unknown>('GET', '/api/operator/security-events/summary', {
        query: {
          ...(query?.window != null ? { window: query.window } : {}),
        },
      })
      return parseWithSchema(
        securityEventsSummaryResponseSchema,
        raw,
        'SecurityEventsSummaryResponse',
      )
    },

    async listSecurityEvents(query) {
      const raw = await client.request<unknown>('GET', '/api/operator/security-events', {
        query: {
          ...(query?.window != null ? { window: query.window } : {}),
          ...(query?.action != null ? { action: query.action } : {}),
          ...(query?.actorUserSlug != null ? { actorUserSlug: query.actorUserSlug } : {}),
          ...(query?.orgSlug != null ? { orgSlug: query.orgSlug } : {}),
          ...(query?.channel != null ? { channel: query.channel } : {}),
          ...(query?.limit != null ? { limit: query.limit } : {}),
          ...(query?.cursor != null ? { cursor: query.cursor } : {}),
        },
      })
      return parseWithSchema(securityEventsListResponseSchema, raw, 'SecurityEventsListResponse')
    },
  }
}
