import type { IncomingMessage, ServerResponse } from 'node:http'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import express from 'express'
import { describe, expect, it, vi } from 'vitest'
import { composedWrite } from '../composedWrite'
import {
  composedActingOrgId,
  composedConfirmedMeta,
  composedMcpCallId,
  createComposedRequest,
  isComposedRequest,
} from '../composeRequest'
import type { Principal } from '../../types/principal'

function echoApp() {
  const app = express()
  app.use(express.json())
  app.use((req, res) => {
    res.status(201).json({
      method: req.method,
      url: req.originalUrl,
      body: req.body as unknown,
      contentType: req.headers['content-type'],
      orgHeader: req.headers['x-org-context'] ?? null,
      composed: isComposedRequest(req),
      mcpCallId: composedMcpCallId(req),
      actingOrgId: composedActingOrgId(req),
    })
  })
  return (req: IncomingMessage, res: ServerResponse) => {
    ;(app as unknown as (a: IncomingMessage, b: ServerResponse, n: () => void) => void)(
      req,
      res,
      () => undefined,
    )
  }
}

describe('composed writes', () => {
  it('streams the JSON body through the real express.json parser', async () => {
    const result = await composedWrite({
      handle: echoApp(),
      method: 'PATCH',
      path: '/api/location-tags/abc123',
      body: JSON.stringify({ name: 'Lease renewal 2027' }),
      mcpCallId: '0123456789abcdef',
      actingOrgId: 9,
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.10',
    })
    expect(result.status).toBe(201)
    expect(result.body).toEqual({
      method: 'PATCH',
      url: '/api/location-tags/abc123',
      body: { name: 'Lease renewal 2027' },
      contentType: 'application/json',
      orgHeader: null,
      composed: true,
      mcpCallId: '0123456789abcdef',
      actingOrgId: 9,
    })
  })

  it('counts content-length in bytes for non-ASCII text', () => {
    const body = JSON.stringify({ name: 'Café' })
    const call = createComposedRequest({
      url: '/api/location-tags',
      method: 'POST',
      body,
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.10',
    })
    expect(call.req.headers['content-length']).toBe(String(Buffer.byteLength(body)))
  })

  it('leaves a GET without a body or call id, and never marks an outside request', async () => {
    const call = createComposedRequest({
      url: '/api/location-tags',
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.10',
    })
    expect(call.req.method).toBe('GET')
    expect(call.req.headers['content-length']).toBeUndefined()
    expect(composedMcpCallId(call.req)).toBeNull()
    expect(composedActingOrgId(call.req)).toBeNull()
    const outside = { headers: { 'x-mcp-call-id': 'forged' } }
    expect(isComposedRequest(outside)).toBe(false)
    expect(composedMcpCallId(outside)).toBeNull()
  })

  it('refuses never-agent paths pre-composition with allowlist gate and never dispatches', async () => {
    const handler = vi.fn()
    const onRefusal = vi.fn().mockResolvedValue(undefined)
    const principal = { effectiveOrgId: 10, effectiveOrgType: 100 } as unknown as Principal
    const stubDs = {
      getRepository: () => ({ findOne: async () => null, find: async () => [] }),
    } as never

    const res = await composedWrite({
      handle: handler,
      method: 'POST',
      path: '/api/me/impersonate?source=test',
      body: JSON.stringify({ targetUserSlug: 'u1' }),
      mcpCallId: 'call-allowlist',
      actingOrgId: 10,
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.10',
      precheck: { dataSource: stubDs, principal, onRefusal },
    })

    expect(res.status).toBe(403)
    expect(res.body).toMatchObject({ status: 403, gate: 'allowlist' })
    expect(onRefusal).toHaveBeenCalledWith('allowlist')
    expect(handler).not.toHaveBeenCalled()
  })

  it('handles malformed JSON body, content-gate refusal without onRefusal, and rejected onRefusal', async () => {
    const handler = vi.fn()
    const principal = { effectiveOrgId: 10, effectiveOrgType: 100 } as unknown as Principal
    const stubDs = {
      getRepository: () => ({ findOne: async () => null, find: async () => [] }),
    } as never

    const malformed = await composedWrite({
      handle: handler,
      method: 'DELETE',
      path: '/api/users/user123',
      body: '{not-json',
      mcpCallId: 'call-malformed',
      actingOrgId: 10,
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.10',
      precheck: {
        dataSource: stubDs,
        principal,
        onRefusal: async () => {
          throw new Error('audit sink unavailable')
        },
      },
    })
    expect(malformed.status).toBe(403)
    expect(malformed.body).toMatchObject({ status: 403, gate: 'confirm_required' })
    expect(handler).not.toHaveBeenCalled()

    const withoutHook = await composedWrite({
      handle: handler,
      method: 'POST',
      path: '/api/orgs',
      body: JSON.stringify({ name: 'Sneaky', type: PLATFORM_ORG_TYPE_CODE }),
      mcpCallId: 'call-platform',
      actingOrgId: 10,
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.10',
      precheck: { dataSource: stubDs, principal },
    })
    expect(withoutHook.status).toBe(403)
    expect(withoutHook.body).toMatchObject({ status: 403, gate: 'platform_protected' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('dispatches permitted prechecked writes with xOrgContext and confirmed metadata', async () => {
    let seenConfirmed: unknown = null
    const app = express()
    app.use(express.json())
    app.use((req, res) => {
      seenConfirmed = composedConfirmedMeta(req)
      res.status(200).json({
        orgHeader: req.headers['x-org-context'] ?? null,
        method: req.method,
      })
    })
    const handle = (req: IncomingMessage, res: ServerResponse) => {
      ;(app as unknown as (a: IncomingMessage, b: ServerResponse, n: () => void) => void)(
        req,
        res,
        () => undefined,
      )
    }
    const principal = { effectiveOrgId: 1, effectiveOrgType: 500 } as unknown as Principal
    const stubDs = {
      getRepository: () => ({
        findOne: async () => ({ id: 42, type: 100 }),
        find: async () => [],
      }),
    } as never

    const res = await composedWrite({
      handle,
      method: 'DELETE',
      path: '/api/users/member1',
      mcpCallId: 'call-confirmed',
      actingOrgId: null,
      xOrgContext: 'clinic-slug',
      confirmed: { payloadHash: 'sha256:abc', stateFingerprint: 'fp-1' },
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.10',
      precheck: { dataSource: stubDs, principal },
    })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ orgHeader: 'clinic-slug', method: 'DELETE' })
    expect(seenConfirmed).toEqual({ payloadHash: 'sha256:abc', stateFingerprint: 'fp-1' })
  })
})
