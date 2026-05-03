import type { FeatureAccessResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type MeApi = {
  featureAccess(xOrgContext?: string): Promise<FeatureAccessResponse>
}

export function createMeApi(client: ApiRequester): MeApi {
  return {
    featureAccess(xOrgContext) {
      return client.request<FeatureAccessResponse>('GET', '/api/me/feature-access', {
        ...(xOrgContext != null ? { xOrgContext } : {}),
      })
    },
  }
}
