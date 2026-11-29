import {
  featureAssignmentResponseSchema,
  membershipFeatureAssignmentsResponseSchema,
  type CreateFeatureAssignmentRequest,
  type FeatureAssignmentResponse,
  type MembershipFeatureAssignmentsResponse,
  type PatchFeatureAssignmentRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type ListMembershipFeatureAssignmentsQuery = {
  includeRevoked?: boolean
}

export type FeatureAssignmentsApi = {
  listForMembership(
    userSlug: string,
    orgSlug: string,
    query?: ListMembershipFeatureAssignmentsQuery,
    xOrgContext?: string,
  ): Promise<MembershipFeatureAssignmentsResponse>
  create(
    userSlug: string,
    orgSlug: string,
    body: CreateFeatureAssignmentRequest,
    xOrgContext?: string,
  ): Promise<FeatureAssignmentResponse>
  patch(
    slug: string,
    body: PatchFeatureAssignmentRequest,
    xOrgContext?: string,
  ): Promise<FeatureAssignmentResponse>
  revoke(slug: string, xOrgContext?: string): Promise<FeatureAssignmentResponse>
}

export function createFeatureAssignmentsApi(client: ApiRequester): FeatureAssignmentsApi {
  return {
    async listForMembership(userSlug, orgSlug, query, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/users/${encodeURIComponent(userSlug)}/memberships/${encodeURIComponent(orgSlug)}/feature-assignments`,
        {
          ...ctx(xOrgContext),
          query: query?.includeRevoked === true ? { includeRevoked: 'true' } : undefined,
        },
      )
      return parseWithSchema(
        membershipFeatureAssignmentsResponseSchema,
        raw,
        'featureAssignments.listForMembership',
      )
    },

    async create(userSlug, orgSlug, body, xOrgContext) {
      const raw = await client.request<unknown>(
        'POST',
        `/api/users/${encodeURIComponent(userSlug)}/memberships/${encodeURIComponent(orgSlug)}/feature-assignments`,
        { ...ctx(xOrgContext), body },
      )
      return parseWithSchema(featureAssignmentResponseSchema, raw, 'featureAssignments.create')
    },

    async patch(slug, body, xOrgContext) {
      const raw = await client.request<unknown>(
        'PATCH',
        `/api/feature-assignments/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
      return parseWithSchema(featureAssignmentResponseSchema, raw, 'featureAssignments.patch')
    },

    async revoke(slug, xOrgContext) {
      const raw = await client.request<unknown>(
        'POST',
        `/api/feature-assignments/${encodeURIComponent(slug)}/revoke`,
        ctx(xOrgContext),
      )
      return parseWithSchema(featureAssignmentResponseSchema, raw, 'featureAssignments.revoke')
    },
  }
}
