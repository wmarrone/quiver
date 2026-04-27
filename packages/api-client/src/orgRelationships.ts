import type {
  CreateOrgRelationshipRequest,
  OrgRelationshipResponse,
  PatchOrgRelationshipRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OrgRelationshipListQuery = {
  sourceOrgId?: number
  targetOrgId?: number
  context?: number
}

export type OrgRelationshipsApi = {
  list(query?: OrgRelationshipListQuery, xOrgContext?: string): Promise<OrgRelationshipResponse[]>
  create(body: CreateOrgRelationshipRequest, xOrgContext?: string): Promise<OrgRelationshipResponse>
  get(slug: string, xOrgContext?: string): Promise<OrgRelationshipResponse>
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

export function createOrgRelationshipsApi(client: ApiRequester): OrgRelationshipsApi {
  return {
    list(query, xOrgContext) {
      return client.request<OrgRelationshipResponse[]>('GET', '/api/org-relationships', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.sourceOrgId != null ? { source: query.sourceOrgId } : {}),
          ...(query?.targetOrgId != null ? { target: query.targetOrgId } : {}),
          ...(query?.context != null ? { context: query.context } : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<OrgRelationshipResponse>('POST', '/api/org-relationships', {
        ...ctx(xOrgContext),
        body,
      })
    },

    get(slug, xOrgContext) {
      return client.request<OrgRelationshipResponse>(
        'GET',
        `/api/org-relationships/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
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
