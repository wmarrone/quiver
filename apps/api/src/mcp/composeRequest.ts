import { Duplex } from 'node:stream'
import { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { Request } from 'express'

export type ComposedMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export type ComposedConfirmedMeta = {
  stateFingerprint?: string
  payloadHash: string
}

type ComposedMarker = {
  mcpCallId: string | null
  actingOrgId: number | null
  confirmed: ComposedConfirmedMeta | null
}

const composed = new WeakMap<object, ComposedMarker>()

class CaptureSocket extends Duplex {
  remoteAddress: string
  constructor(ip: string) {
    super()
    this.remoteAddress = ip
  }
  override _read(): void {}
  override _write(
    _chunk: unknown,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    callback()
  }
}

export function isComposedRequest(req: object): boolean {
  return composed.has(req)
}

/** The tool call id for a composed request. Never read from a header. */
export function composedMcpCallId(req: object): string | null {
  return composed.get(req)?.mcpCallId ?? null
}

/**
 * Membership id for this composed call. Null means the tool omitted orgSlug
 * and the Bearer rebuild uses the default org. Never read from a header.
 */
export function composedActingOrgId(req: object): number | null {
  return composed.get(req)?.actingOrgId ?? null
}

/**
 * Confirmation metadata for a composed write whose confirm token was redeemed
 * server-side. Never read from headers.
 */
export function composedConfirmedMeta(req: object): ComposedConfirmedMeta | null {
  return composed.get(req)?.confirmed ?? null
}

export type ComposedCall = {
  req: IncomingMessage & Request
  res: ServerResponse
  done: Promise<{ status: number; body: unknown }>
}

/**
 * In-process request for one allowlisted route. The WeakMap is private:
 * `via: mcp` and `mcpCallId` are set only for requests this function builds.
 * A body is pushed into the request stream so the app's `express.json()` parses it.
 */
export function createComposedRequest(options: {
  url: string
  authorization: string
  remoteAddress: string
  xOrgContext?: string
  method?: ComposedMethod
  body?: string
  mcpCallId?: string
  actingOrgId?: number | null
  confirmed?: ComposedConfirmedMeta | null
}): ComposedCall {
  const socket = new CaptureSocket(options.remoteAddress)
  const req = new IncomingMessage(socket as unknown as Socket) as IncomingMessage & Request
  req.method = options.method ?? 'GET'
  req.url = options.url
  req.headers = {
    authorization: options.authorization,
    'x-forwarded-for': options.remoteAddress,
    host: '127.0.0.1',
  }
  if (options.xOrgContext != null && options.xOrgContext.length > 0) {
    req.headers['x-org-context'] = options.xOrgContext
  }
  if (options.body != null) {
    const bytes = Buffer.from(options.body, 'utf8')
    req.headers['content-type'] = 'application/json'
    req.headers['content-length'] = String(bytes.length)
    req.push(bytes)
    req.push(null)
  }
  composed.set(req, {
    mcpCallId: options.mcpCallId ?? null,
    actingOrgId: options.actingOrgId ?? null,
    confirmed: options.confirmed ?? null,
  })
  const res = new ServerResponse(req)
  const chunks: Buffer[] = []
  const done = new Promise<{ status: number; body: unknown }>((resolve) => {
    const origEnd = res.end.bind(res)
    res.end = ((chunk?: unknown, encoding?: unknown, cb?: unknown) => {
      if (chunk != null && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
      }
      const text = Buffer.concat(chunks).toString('utf8')
      let body: unknown = null
      if (text.length > 0) {
        try {
          body = JSON.parse(text) as unknown
        } catch {
          body = text
        }
      }
      resolve({ status: res.statusCode || 200, body })
      const callback =
        typeof encoding === 'function' ? encoding : typeof cb === 'function' ? cb : undefined
      return origEnd(chunk as never, encoding as never, callback as never)
    }) as typeof res.end
  })
  const origWrite = res.write.bind(res)
  res.write = ((chunk: unknown, encoding?: unknown, cb?: unknown) => {
    if (chunk != null) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
    return origWrite(chunk as never, encoding as never, cb as never)
  }) as typeof res.write
  return { req, res, done }
}
