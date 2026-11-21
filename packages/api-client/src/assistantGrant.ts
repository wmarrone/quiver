import { assistantGrantResponseSchema, type AssistantGrantResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

export type AssistantGrantApi = {
  get(): Promise<AssistantGrantResponse>
  disconnect(): Promise<void>
  /** Session only. Settings cannot turn write on. */
  downgradeToRead(): Promise<void>
}

export function createAssistantGrantApi(client: ApiRequester): AssistantGrantApi {
  return {
    async get() {
      const body = await client.request<unknown>('GET', '/api/me/assistant-grant')
      return parseWithSchema(assistantGrantResponseSchema, body, 'assistantGrant.get')
    },
    async disconnect() {
      await client.request('POST', '/api/me/assistant-grant/disconnect', { parseJson: false })
    },
    async downgradeToRead() {
      await client.request('POST', '/api/me/assistant-grant/scope', {
        body: { level: 'read' },
        parseJson: false,
      })
    },
  }
}
