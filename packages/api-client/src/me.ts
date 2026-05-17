import type { FeatureAccessResponse, MyOrgsResponse, SetActiveOrgRequest } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type MeApi = {
  featureAccess(xOrgContext?: string): Promise<FeatureAccessResponse>
  listOrgs(): Promise<MyOrgsResponse>
  setActiveOrg(body: SetActiveOrgRequest): Promise<void>
  /** Platform operator only. 204 No Content on success. */
  startImpersonation(userId: number): Promise<void>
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
  }
}
