import { lookup } from 'node:dns/promises'
import type { ClientRequest, IncomingMessage } from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import type { LookupFunction } from 'node:net'

export class WebhookDestinationError extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.name = 'WebhookDestinationError'
    this.code = code
  }
}

const HOP_BY_HOP = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'keep-alive',
  'upgrade',
  'te',
  'trailer',
  'proxy-connection',
  'proxy-authorization',
])

/** RFC 7230 token. Rejects spaces, colons, and other characters Node would refuse later. */
const HEADER_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

const PRIVATE_NETS = new BlockList()
PRIVATE_NETS.addSubnet('0.0.0.0', 8, 'ipv4')
PRIVATE_NETS.addSubnet('10.0.0.0', 8, 'ipv4')
PRIVATE_NETS.addSubnet('100.64.0.0', 10, 'ipv4')
PRIVATE_NETS.addSubnet('127.0.0.0', 8, 'ipv4')
PRIVATE_NETS.addSubnet('169.254.0.0', 16, 'ipv4')
PRIVATE_NETS.addSubnet('172.16.0.0', 12, 'ipv4')
PRIVATE_NETS.addSubnet('192.168.0.0', 16, 'ipv4')
PRIVATE_NETS.addAddress('::1', 'ipv6')
PRIVATE_NETS.addAddress('::', 'ipv6')
PRIVATE_NETS.addSubnet('fe80::', 10, 'ipv6')
PRIVATE_NETS.addSubnet('fc00::', 7, 'ipv6')
PRIVATE_NETS.addSubnet('fec0::', 10, 'ipv6')
PRIVATE_NETS.addSubnet('ff00::', 8, 'ipv6')

export function assertHeaderName(name: string): void {
  if (name !== name.trim() || !HEADER_TOKEN.test(name)) {
    throw new WebhookDestinationError('invalid_header_name')
  }
  if (HOP_BY_HOP.has(name.toLowerCase())) {
    throw new WebhookDestinationError('hop_by_hop_header')
  }
}

export function isPrivateAddress(address: string): boolean {
  const ip = address.trim().toLowerCase()
  const family = isIP(ip)
  if (family === 0) return true
  return PRIVATE_NETS.check(ip, family === 4 ? 'ipv4' : 'ipv6')
}

export type CheckedWebhookUrl = URL & { pinnedAddress: string }

/**
 * Partner URL must be HTTPS, with no userinfo and no query string.
 * Resolves the host once. Every answer must be public. `pinnedAddress` is
 * the address the later connection must use, so a second lookup cannot move it.
 */
export async function assertPublicHttpsUrl(
  raw: string,
  resolve: (hostname: string) => Promise<string[]> = defaultResolve,
): Promise<CheckedWebhookUrl> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new WebhookDestinationError('invalid_url')
  }
  if (url.protocol !== 'https:') throw new WebhookDestinationError('https_required')
  if (url.username.length > 0 || url.password.length > 0) {
    throw new WebhookDestinationError('userinfo_forbidden')
  }
  if (url.search.length > 0) throw new WebhookDestinationError('query_forbidden')
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host === 'metadata.google.internal') {
    throw new WebhookDestinationError('private_host')
  }
  const addresses = isIP(host) ? [host] : await resolve(host)
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new WebhookDestinationError('private_host')
  }
  const pinnedAddress = addresses[0]
  if (pinnedAddress == null) throw new WebhookDestinationError('private_host')
  return Object.assign(url, { pinnedAddress })
}

async function defaultResolve(hostname: string): Promise<string[]> {
  const records = await lookup(hostname, { all: true, verbatim: true })
  return records.map((r) => r.address)
}

export const WEBHOOK_CALL_TIMEOUT_MS = 5_000
export const WEBHOOK_BATCH_BUDGET_MS = 20_000

/** How many partner calls fit in one batch if each uses its full timeout. */
export const WEBHOOK_BATCH_MAX_CALLS = Math.max(
  1,
  Math.floor(WEBHOOK_BATCH_BUDGET_MS / WEBHOOK_CALL_TIMEOUT_MS),
)

export function pinnedLookup(pinnedAddress: string): LookupFunction {
  const family = isIP(pinnedAddress) === 6 ? 6 : 4
  return (_hostname, options, callback) => {
    const all = typeof options === 'object' && options.all === true
    if (all) {
      callback(null, [{ address: pinnedAddress, family }])
      return
    }
    callback(null, pinnedAddress, family)
  }
}

export type PartnerRequest = (
  options: https.RequestOptions,
  callback?: (res: IncomingMessage) => void,
) => ClientRequest

function discardBody(res: IncomingMessage): void {
  res.resume()
}

async function sendPinned(
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string },
  pinnedAddress: string,
  request: PartnerRequest,
): Promise<{ status: number }> {
  const target = new URL(url)
  const headers = { ...init.headers }
  delete headers.host
  delete headers.Host
  return new Promise((resolve, reject) => {
    const req = request(
      {
        protocol: 'https:',
        hostname: target.hostname,
        servername: target.hostname,
        port: target.port === '' ? 443 : Number(target.port),
        method: init.method,
        path: `${target.pathname}${target.search}`,
        headers,
        lookup: pinnedLookup(pinnedAddress),
        timeout: WEBHOOK_CALL_TIMEOUT_MS,
      },
      (res) => {
        discardBody(res)
        resolve({ status: res.statusCode ?? 0 })
      },
    )
    req.on('timeout', () => {
      req.destroy(new Error('webhook_timeout'))
    })
    req.on('error', reject)
    if (init.method === 'POST' && init.body != null) req.write(init.body)
    req.end()
  })
}

/**
 * Connects to `pinnedAddress` only. A thrown error, including the call timeout,
 * is not a retry. Callers retry only a completed 429 or 5xx response.
 */
export async function sendPartnerRequest(
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string },
  options?: {
    pinnedAddress?: string
    fetchImpl?: typeof fetch
    request?: PartnerRequest
  },
): Promise<{ status: number }> {
  if (options?.fetchImpl != null) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), WEBHOOK_CALL_TIMEOUT_MS)
    try {
      const response = await options.fetchImpl(url, {
        method: init.method,
        headers: init.headers,
        body: init.method === 'POST' ? init.body : undefined,
        redirect: 'error',
        signal: controller.signal,
      })
      await response.body?.cancel().catch(() => undefined)
      return { status: response.status }
    } finally {
      clearTimeout(timer)
    }
  }
  if (options?.pinnedAddress == null) {
    throw new WebhookDestinationError('private_host')
  }
  return sendPinned(url, init, options.pinnedAddress, options.request ?? https.request)
}
