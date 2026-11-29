import {
  orgFeatureHoldersResponseSchema,
  type CreateOrgFromScenarioRequest,
  type CreateOrgFromScenarioResponse,
  type CreateOrgRequest,
  type FeatureKey,
  type OrgFeatureAccessOverridesPayload,
  type OrgFeatureHoldersResponse,
  type OrgNetworkResponse,
  type OrgRelationshipResponse,
  type OrgListResponse,
  type OrgResponse,
  type PatchOrgRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'
import type { RequestOptions } from './client.js'
import { parseWithSchema } from './parseResponse.js'

export type OrgFeatureHoldersQuery = {
  featureKey?: FeatureKey
  practiceSlug?: string
}

export type OrgListQuery = {
  includeDeactivated?: boolean
  type?: number
}

export type OrgGetQuery = {
  includeDeactivated?: boolean
}

export type OrgListRelationshipsQuery = {
  includeDeactivated?: boolean
}

export type OrgNetworkQuery = {
  depth?: number
  /** Comma-separated relationship context keys (e.g. `portfolio,holding`). */
  contexts?: string
  perspective?: string
  includeDeactivated?: boolean
  hipaaBaOnly?: boolean
}

function buildOrgNetworkQuery(q: OrgNetworkQuery): Record<string, string | number | boolean> {
  const query: Record<string, string | number | boolean> = {}
  if (q.depth != null) {
    query.depth = q.depth
  }
  if (q.contexts != null) {
    query.contexts = q.contexts
  }
  if (q.perspective != null) {
    query.perspective = q.perspective
  }
  if (q.includeDeactivated === true) {
    query.includeDeactivated = true
  }
  if (q.hipaaBaOnly === true) {
    query.hipaaBaOnly = true
  }
  return query
}

function orgOpts(xOrgContext?: string, extra?: RequestOptions): RequestOptions | undefined {
  const base: RequestOptions = { ...(extra ?? {}) }
  if (xOrgContext != null) {
    base.xOrgContext = xOrgContext
  }
  return Object.keys(base).length > 0 ? base : undefined
}

export type OrgsApi = {
  list(query?: OrgListQuery, xOrgContext?: string): Promise<OrgListResponse[]>
  get(slug: string, query?: OrgGetQuery, xOrgContext?: string): Promise<OrgResponse>
  /** All org_relationship rows where the org participates (source or target). */
  listRelationships(
    orgSlug: string,
    query?: OrgListRelationshipsQuery,
    xOrgContext?: string,
  ): Promise<OrgRelationshipResponse[]>
  getNetwork(query?: OrgNetworkQuery, xOrgContext?: string): Promise<OrgNetworkResponse>
  getOrgNetwork(
    orgSlug: string,
    query?: OrgNetworkQuery,
    xOrgContext?: string,
  ): Promise<OrgNetworkResponse>
  create(body: CreateOrgRequest, xOrgContext?: string): Promise<OrgResponse>
  createFromScenario(
    body: CreateOrgFromScenarioRequest,
    xOrgContext?: string,
  ): Promise<CreateOrgFromScenarioResponse>
  update(slug: string, body: PatchOrgRequest, xOrgContext?: string): Promise<OrgResponse>
  deactivate(slug: string, xOrgContext?: string): Promise<void>
  getFeatureAccessOverrides(
    orgSlug: string,
    xOrgContext?: string,
  ): Promise<OrgFeatureAccessOverridesPayload>
  putFeatureAccessOverrides(
    orgSlug: string,
    body: OrgFeatureAccessOverridesPayload,
    xOrgContext?: string,
  ): Promise<void>
  deleteFeatureAccessOverrides(orgSlug: string, xOrgContext?: string): Promise<void>
  getFeatureHolders(
    orgSlug: string,
    query?: OrgFeatureHoldersQuery,
    xOrgContext?: string,
  ): Promise<OrgFeatureHoldersResponse>
}

export function createOrgsApi(client: ApiRequester): OrgsApi {
  return {
    list(query, xOrgContext) {
      return client.request<OrgListResponse[]>('GET', '/api/orgs', {
        ...orgOpts(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
          ...(query?.type !== undefined ? { type: query.type } : {}),
        },
      })
    },

    get(slug, query, xOrgContext) {
      return client.request<OrgResponse>('GET', `/api/orgs/${encodeURIComponent(slug)}`, {
        ...orgOpts(xOrgContext),
        query:
          query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : undefined,
      })
    },

    listRelationships(orgSlug, query, xOrgContext) {
      const q = query ?? {}
      return client.request<OrgRelationshipResponse[]>(
        'GET',
        `/api/orgs/${encodeURIComponent(orgSlug)}/relationships`,
        orgOpts(xOrgContext, {
          query: q.includeDeactivated === true ? { includeDeactivated: true } : undefined,
        }),
      )
    },

    getNetwork(query, xOrgContext) {
      const q = query ?? {}
      return client.request<OrgNetworkResponse>('GET', '/api/orgs/network', {
        ...orgOpts(xOrgContext),
        query: buildOrgNetworkQuery(q),
      })
    },

    getOrgNetwork(orgSlug, query, xOrgContext) {
      const q = query ?? {}
      return client.request<OrgNetworkResponse>(
        'GET',
        `/api/orgs/${encodeURIComponent(orgSlug)}/network`,
        {
          ...orgOpts(xOrgContext),
          query: buildOrgNetworkQuery(q),
        },
      )
    },

    create(body, xOrgContext) {
      return client.request<OrgResponse>('POST', '/api/orgs', { ...orgOpts(xOrgContext), body })
    },

    createFromScenario(body, xOrgContext) {
      return client.request<CreateOrgFromScenarioResponse>('POST', '/api/orgs/from-scenario', {
        ...orgOpts(xOrgContext),
        body,
      })
    },

    update(slug, body, xOrgContext) {
      return client.request<OrgResponse>('PATCH', `/api/orgs/${encodeURIComponent(slug)}`, {
        ...orgOpts(xOrgContext),
        body,
      })
    },

    deactivate(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/orgs/${encodeURIComponent(slug)}`,
        orgOpts(xOrgContext),
      )
    },

    getFeatureAccessOverrides(orgSlug, xOrgContext) {
      return client.request<OrgFeatureAccessOverridesPayload>(
        'GET',
        `/api/orgs/${encodeURIComponent(orgSlug)}/feature-access/overrides`,
        orgOpts(xOrgContext),
      )
    },

    putFeatureAccessOverrides(orgSlug, body, xOrgContext) {
      return client.request<undefined>(
        'PUT',
        `/api/orgs/${encodeURIComponent(orgSlug)}/feature-access/overrides`,
        { ...orgOpts(xOrgContext), body },
      )
    },

    deleteFeatureAccessOverrides(orgSlug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/orgs/${encodeURIComponent(orgSlug)}/feature-access/overrides`,
        orgOpts(xOrgContext),
      )
    },

    async getFeatureHolders(orgSlug, query, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/orgs/${encodeURIComponent(orgSlug)}/feature-holders`,
        orgOpts(xOrgContext, {
          query: {
            ...(query?.featureKey != null ? { featureKey: query.featureKey } : {}),
            ...(query?.practiceSlug != null ? { practiceSlug: query.practiceSlug } : {}),
          },
        }),
      )
      return parseWithSchema(orgFeatureHoldersResponseSchema, raw, 'orgs.getFeatureHolders')
    },
  }
}
