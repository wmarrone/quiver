import type { Request } from 'express'
import { describe, expect, it } from 'vitest'
import {
  assistantAuthorizationServerMetadata,
  assistantProtectedResourceMetadata,
} from '../assistantMcpMetadata'

function request(host?: string): Request {
  return {
    header: (name: string) => (name === 'host' ? host : undefined),
  } as Request
}

describe('assistant MCP metadata', () => {
  it('lists read scopes when write is off, unread, or the setting read throws', async () => {
    const read = ['openid', 'quiver/api.read']
    const absent = await assistantAuthorizationServerMetadata(undefined)
    expect(absent.scopes_supported).toEqual(read)
    const off = await assistantAuthorizationServerMetadata(async () => false)
    expect(off.scopes_supported).toEqual(read)
    const failed = await assistantProtectedResourceMetadata(request('api.example'), async () => {
      throw new Error('settings')
    })
    expect(failed.scopes_supported).toEqual(['quiver/api.read', 'openid'])
    expect(failed.request_host).toBe('api.example')
    const missingHost = await assistantProtectedResourceMetadata(request(), async () => false)
    expect(missingHost.request_host).toBe('')
  })

  it('adds the write scope when the setting is on', async () => {
    const on = await assistantAuthorizationServerMetadata(async () => true)
    expect(on.scopes_supported).toEqual(['openid', 'quiver/api.read', 'quiver/api.write'])
    const listed = await assistantProtectedResourceMetadata(
      request('api.example'),
      async () => true,
    )
    expect(listed.scopes_supported).toEqual(['quiver/api.read', 'openid', 'quiver/api.write'])
  })
})
