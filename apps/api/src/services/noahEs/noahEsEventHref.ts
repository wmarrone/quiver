import { isIP } from 'node:net'
import { allowlistedHttpsUrl } from './allowlist'
import { NOAH_ES_ACTION_DATA_FMT } from './noahEsHarvestHttp'
import { isPrivateAddress } from '../marketing/webhookDestination'

const ACTION_HREF = /\/Patients\/([^/]+)\/([^/]+)\/action\/([^/]+)\/?$/i

/**
 * HTTPS, same host as the connection API base, no private or metadata address.
 * A rejected href is not replaced with one we build.
 */
export function noahEsAllowlistedEventHref(
  href: string,
  apiBaseUrl: string,
  tenantId: string,
): URL | null {
  let baseHost: string
  try {
    baseHost = new URL(apiBaseUrl).host
  } catch {
    return null
  }
  const target = allowlistedHttpsUrl(href, [baseHost])
  if (target == null) return null
  if (target.host !== baseHost) return null
  if (hrefHostIsBlocked(target.hostname)) return null
  const prefix = `/${tenantId}/api/`
  if (!target.pathname.toLowerCase().startsWith(prefix.toLowerCase())) return null
  return target
}

/**
 * `isPrivateAddress` treats a DNS name as private. Call it only for an IP literal.
 * Host equality with the connection API base is the allowlist; this blocks a
 * literal private, link-local, or metadata address that somehow matched.
 */
function hrefHostIsBlocked(hostname: string): boolean {
  const host = hostname.trim().toLowerCase()
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    host === '169.254.169.254'
  ) {
    return true
  }
  if (isIP(host) !== 0 && isPrivateAddress(host)) return true
  return false
}

/** Prefer Rel `self` with a non-null href. Index 0 is often a legacy self with a null href. */
export function noahEsSelfHref(references: unknown): string | null {
  if (!Array.isArray(references)) return null
  for (const entry of references) {
    if (entry == null || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const rel = record.Rel ?? record.rel
    const href = record.Href ?? record.href
    if (
      typeof rel === 'string' &&
      rel.toLowerCase() === 'self' &&
      typeof href === 'string' &&
      href.length > 0
    ) {
      return href
    }
  }
  return null
}

export function noahEsActionSessionFromHref(href: string): {
  patientId: string
  sessionId: string
  actionId: string
} | null {
  let path: string
  try {
    path = new URL(href).pathname
  } catch {
    return null
  }
  const match = ACTION_HREF.exec(path)
  if (match == null) return null
  return {
    patientId: match[1]!.toLowerCase(),
    sessionId: match[2]!.toLowerCase(),
    actionId: match[3]!.toLowerCase(),
  }
}

/** Sets dataFmt (default NOAH_ES_ACTION_DATA_FMT = 500) on the same host and path. An existing value is replaced. */
export function noahEsActionFetchUrl(
  href: string,
  dataFmt = NOAH_ES_ACTION_DATA_FMT,
): string | null {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  url.searchParams.set('dataFmt', String(dataFmt))
  return url.toString()
}

/**
 * Patient chart URL derived from an allowlisted action href.
 * Same origin, path `/{tenantId}/api/Patients/{patientId}`. Not built from scratch.
 */
export function noahEsPatientChartUrlFromActionHref(href: string, tenantId: string): string | null {
  const session = noahEsActionSessionFromHref(href)
  if (session == null || tenantId.trim().length === 0) return null
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  const prefix = `/${tenantId}/api/`
  if (!url.pathname.toLowerCase().startsWith(prefix.toLowerCase())) return null
  url.pathname = `/${tenantId}/api/Patients/${session.patientId}`
  url.search = ''
  url.hash = ''
  return url.toString()
}
