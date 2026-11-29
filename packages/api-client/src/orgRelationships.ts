import type {
  CreateOrgRelationshipRequest,
  OrgRelationshipResponse,
  PatchOrgRelationshipRequest,
} from '@quiver/types'
import type { ApiRequester, RequestOptions } from './client.js'

export type OrgRelationshipListQuery = {
  sourceOrgSlug?: string
  targetOrgSlug?: string
  context?: number
  /** When true, include relationships with `deactivatedAt` set (default: active only). */
  includeDeactivated?: boolean
}

export type OrgRelationshipsApi = {
  list(query?: OrgRelationshipListQuery, xOrgContext?: string): Promise<OrgRelationshipResponse[]>
  create(body: CreateOrgRelationshipRequest, xOrgContext?: string): Promise<OrgRelationshipResponse>
  /**
   * @param queryOrXOrg — optional `{ includeDeactivated: true }`, or pass platform `xOrgContext` string (legacy).
   */
  get(
    slug: string,
    queryOrXOrg?: { includeDeactivated?: boolean } | string,
    xOrgContext?: string,
  ): Promise<OrgRelationshipResponse>
  patch(
    slug: string,
    body: PatchOrgRelationshipRequest,
    xOrgContext?: string,
  ): Promise<OrgRelationshipResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

function relOpts(xOrgContext?: string, extra?: RequestOptions): RequestOptions | undefined {
  const base: RequestOptions = { ...(extra ?? {}) }
  if (xOrgContext != null) {
    base.xOrgContext = xOrgContext
  }
  return Object.keys(base).length > 0 ? base : undefined
}

export function createOrgRelationshipsApi(client: ApiRequester): OrgRelationshipsApi {
  return {
    list(query, xOrgContext) {
      return client.request<OrgRelationshipResponse[]>('GET', '/api/org-relationships', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.sourceOrgSlug != null ? { sourceOrgSlug: query.sourceOrgSlug } : {}),
          ...(query?.targetOrgSlug != null ? { targetOrgSlug: query.targetOrgSlug } : {}),
          ...(query?.context != null ? { context: query.context } : {}),
          ...(query?.includeDeactivated === true ? { includeDeactivated: true } : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<OrgRelationshipResponse>('POST', '/api/org-relationships', {
        ...ctx(xOrgContext),
        body,
      })
    },

    get(slug, queryOrXOrg, xOrgContext) {
      let includeDeactivated = false
      let xc = xOrgContext
      if (typeof queryOrXOrg === 'string') {
        xc = queryOrXOrg
      } else if (queryOrXOrg?.includeDeactivated === true) {
        includeDeactivated = true
      }
      return client.request<OrgRelationshipResponse>(
        'GET',
        `/api/org-relationships/${encodeURIComponent(slug)}`,
        relOpts(xc, {
          query: includeDeactivated ? { includeDeactivated: true } : undefined,
        }),
      )
    },

    patch(slug, body, xOrgContext) {
      return client.request<OrgRelationshipResponse>(
        'PATCH',
        `/api/org-relationships/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/org-relationships/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
