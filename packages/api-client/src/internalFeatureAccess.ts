import type {
  ApplyFeatureTemplateRequest,
  ApplyFeatureTemplateResponse,
  FeatureAccessDefaultsPayload,
  PutFeatureAccessDefaultsRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type InternalFeatureAccessApi = {
  getDefaults(): Promise<FeatureAccessDefaultsPayload>
  putDefaults(body: PutFeatureAccessDefaultsRequest): Promise<void>
  deleteDefaults(): Promise<void>
  previewApplyTemplate(orgSlugs: string[]): Promise<ApplyFeatureTemplateResponse>
  applyTemplate(body: ApplyFeatureTemplateRequest): Promise<ApplyFeatureTemplateResponse>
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
    previewApplyTemplate(orgSlugs) {
      const q = new URLSearchParams({ orgSlugs: orgSlugs.join(',') })
      return client.request<ApplyFeatureTemplateResponse>(
        'GET',
        `/api/internal/feature-access/apply-template?${q.toString()}`,
        {},
      )
    },
    applyTemplate(body) {
      return client.request<ApplyFeatureTemplateResponse>(
        'POST',
        '/api/internal/feature-access/apply-template',
        { body },
      )
    },
  }
}
