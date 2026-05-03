import type { FeatureAccessDefaultsPayload, PutFeatureAccessDefaultsRequest } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type InternalFeatureAccessApi = {
  getDefaults(): Promise<FeatureAccessDefaultsPayload>
  putDefaults(body: PutFeatureAccessDefaultsRequest): Promise<void>
  deleteDefaults(): Promise<void>
}

export function createInternalFeatureAccessApi(client: ApiRequester): InternalFeatureAccessApi {
  return {
    getDefaults() {
      return client.request<FeatureAccessDefaultsPayload>(
        'GET',
        '/api/internal/feature-access/defaults',
        {},
      )
    },
    putDefaults(body) {
      return client.request<undefined>('PUT', '/api/internal/feature-access/defaults', { body })
    },
    deleteDefaults() {
      return client.request<undefined>('DELETE', '/api/internal/feature-access/defaults', {})
    },
  }
}
