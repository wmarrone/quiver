import type { IncomingMessage, ServerResponse } from 'node:http'
import express from 'express'
import { describe, expect, it } from 'vitest'
import { composedWrite } from '../composedWrite'
import {
  composedActingOrgId,
  composedMcpCallId,
  createComposedRequest,
  isComposedRequest,
} from '../composeRequest'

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
})
