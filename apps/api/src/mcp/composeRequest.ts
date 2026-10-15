import { Duplex } from 'node:stream'
import { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { Request } from 'express'

const composed = new WeakSet<object>()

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

export type ComposedCall = {
  req: IncomingMessage & Request
  res: ServerResponse
  done: Promise<{ status: number; body: unknown }>
}

/**
 * In-process request for one allowlisted GET. The WeakSet is private:
 * `via: mcp` is set only for requests this function builds.
 */
export function createComposedRequest(options: {
  url: string
  authorization: string
  remoteAddress: string
  xOrgContext?: string
}): ComposedCall {
  const socket = new CaptureSocket(options.remoteAddress)
  const req = new IncomingMessage(socket as unknown as Socket) as IncomingMessage & Request
  req.method = 'GET'
  req.url = options.url
  req.headers = {
    authorization: options.authorization,
    'x-forwarded-for': options.remoteAddress,
    host: '127.0.0.1',
  }
  if (options.xOrgContext != null && options.xOrgContext.length > 0) {
    req.headers['x-org-context'] = options.xOrgContext
  }
  composed.add(req)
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
