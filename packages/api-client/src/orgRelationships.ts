import type { CreateOrgRelationshipRequest, OrgRelationshipResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OrgRelationshipListQuery = {
  sourceOrgId?: number
  targetOrgId?: number
  context?: number
}

export type OrgRelationshipsApi = {
  list(query?: OrgRelationshipListQuery, xOrgContext?: string): Promise<OrgRelationshipResponse[]>
  create(body: CreateOrgRelationshipRequest, xOrgContext?: string): Promise<OrgRelationshipResponse>
  remove(id: number, xOrgContext?: string): Promise<void>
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

    remove(id, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/org-relationships/${encodeURIComponent(String(id))}`,
        ctx(xOrgContext),
      )
    },
  }
}
