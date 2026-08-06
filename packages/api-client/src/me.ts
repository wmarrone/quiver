import type { FeatureAccessResponse, MyOrgsResponse, SetActiveOrgRequest } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type ImpersonationCandidate = {
  id: number
  email: string
  firstName: string
  lastName: string
  isAdmin: boolean
  isProvider: boolean
}

export type ImpersonationCandidatesResponse = {
  users: ImpersonationCandidate[]
}

export type ListImpersonationCandidatesQuery = {
  orgSlug: string
  q?: string
}

export type MeApi = {
  featureAccess(xOrgContext?: string): Promise<FeatureAccessResponse>
  listOrgs(): Promise<MyOrgsResponse>
  setActiveOrg(body: SetActiveOrgRequest): Promise<void>
  /** Platform operator only. 204 No Content on success. */
  startImpersonation(userId: number): Promise<void>
  /** Platform operator only (or platform home admin while impersonating). 204. */
  stopImpersonation(): Promise<void>
  /** Platform operator only. */
  listImpersonationCandidates(
    query: ListImpersonationCandidatesQuery,
  ): Promise<ImpersonationCandidatesResponse>
}

export function createMeApi(client: ApiRequester): MeApi {
  return {
    featureAccess(xOrgContext) {
      return client.request<FeatureAccessResponse>('GET', '/api/me/feature-access', {
        ...(xOrgContext != null ? { xOrgContext } : {}),
      })
    },
    listOrgs() {
      return client.request<MyOrgsResponse>('GET', '/api/me/orgs', {})
    },
    setActiveOrg(body) {
      return client.request<void>('POST', '/api/me/active-org', { body })
    },
    startImpersonation(userId) {
      return client.request<void>('POST', '/api/me/impersonate', { body: { userId } })
    },
    stopImpersonation() {
      return client.request<void>('DELETE', '/api/me/impersonate', {})
    },
    listImpersonationCandidates(query) {
      return client.request<ImpersonationCandidatesResponse>(
        'GET',
        '/api/me/impersonate/candidates',
        {
          query: {
            orgSlug: query.orgSlug,
            ...(query.q != null && query.q.length > 0 ? { q: query.q } : {}),
          },
        },
      )
    },
  }
}
