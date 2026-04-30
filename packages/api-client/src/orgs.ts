import type {
  CreateOrgRequest,
  OrgRelationshipResponse,
  OrgResponse,
  PatchOrgRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'
import type { RequestOptions } from './client.js'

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

function orgOpts(xOrgContext?: string, extra?: RequestOptions): RequestOptions | undefined {
  const base: RequestOptions = { ...(extra ?? {}) }
  if (xOrgContext != null) {
    base.xOrgContext = xOrgContext
  }
  return Object.keys(base).length > 0 ? base : undefined
}

export type OrgsApi = {
  list(query?: OrgListQuery, xOrgContext?: string): Promise<OrgResponse[]>
  get(slug: string, query?: OrgGetQuery, xOrgContext?: string): Promise<OrgResponse>
  /** All org_relationship rows where the org participates (source or target). */
  listRelationships(
    orgSlug: string,
    query?: OrgListRelationshipsQuery,
    xOrgContext?: string,
  ): Promise<OrgRelationshipResponse[]>
  create(body: CreateOrgRequest, xOrgContext?: string): Promise<OrgResponse>
  update(slug: string, body: PatchOrgRequest, xOrgContext?: string): Promise<OrgResponse>
  deactivate(slug: string, xOrgContext?: string): Promise<void>
}

export function createOrgsApi(client: ApiRequester): OrgsApi {
  return {
    list(query, xOrgContext) {
      return client.request<OrgResponse[]>('GET', '/api/orgs', {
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

    create(body, xOrgContext) {
      return client.request<OrgResponse>('POST', '/api/orgs', { ...orgOpts(xOrgContext), body })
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
  }
}
