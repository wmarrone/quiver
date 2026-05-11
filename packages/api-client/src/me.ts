import type { FeatureAccessResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type MeApi = {
  featureAccess(xOrgContext?: string): Promise<FeatureAccessResponse>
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
    startImpersonation(userId) {
      return client.request<void>('POST', '/api/me/impersonate', { body: { userId } })
    },
  }
}
