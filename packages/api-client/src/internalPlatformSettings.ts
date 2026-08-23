import type {
  PlatformSettingsMetaPayload,
  PutPlatformSettingsRequest,
} from '@quiver/types'
import { platformSettingsMetaPayloadSchema } from '@quiver/types'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

export type InternalPlatformSettingsApi = {
  get(): Promise<PlatformSettingsMetaPayload>
  put(body: PutPlatformSettingsRequest): Promise<void>
  clear(): Promise<void>
}

export function createInternalPlatformSettingsApi(
  client: ApiRequester,
): InternalPlatformSettingsApi {
  return {
    async get() {
      const raw = await client.request<unknown>('GET', '/api/internal/platform-settings', {})
      return parseWithSchema(platformSettingsMetaPayloadSchema, raw, 'platformSettings.get')
    },
    put(body) {
      return client.request<undefined>('PUT', '/api/internal/platform-settings', { body })
    },
    clear() {
      return client.request<undefined>('DELETE', '/api/internal/platform-settings', {})
    },
  }
}
