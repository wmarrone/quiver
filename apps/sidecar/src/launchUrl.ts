import { ARROW_WEB_ORIGIN } from './runtimeConfig.js'

/** Matches @quiver/types slugField: 1–24 ASCII alphanumeric characters. */
const LAUNCH_SLUG_RE = /^[a-z0-9]{1,24}$/i

export function isValidLaunchSlug(candidate: unknown): candidate is string {
  return typeof candidate === 'string' && LAUNCH_SLUG_RE.test(candidate)
}

function parseWebOrigin(webOrigin: string): string | null {
  try {
    const parsed = new URL(webOrigin)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.origin
  } catch {
    return null
  }
}

export function buildVisitWorkspaceLaunchUrl(params: {
  patientSlug: string
  visitSlug: string
  orgSlug: string
  webOrigin?: string
}): string | null {
  if (
    !isValidLaunchSlug(params.patientSlug) ||
    !isValidLaunchSlug(params.visitSlug) ||
    !isValidLaunchSlug(params.orgSlug)
  ) {
    return null
  }
  const origin = parseWebOrigin(params.webOrigin ?? ARROW_WEB_ORIGIN)
  if (origin === null) return null
  try {
    const url = new URL(
      `/clinical-review/${params.patientSlug}/visits/${params.visitSlug}`,
      origin,
    )
    url.searchParams.set('practice', params.orgSlug)
    if (url.origin !== origin) return null
    return url.toString()
  } catch {
    return null
  }
}

export function buildPatientChartLaunchUrl(params: {
  patientSlug: string
  orgSlug: string
  webOrigin?: string
}): string | null {
  if (!isValidLaunchSlug(params.patientSlug) || !isValidLaunchSlug(params.orgSlug)) {
    return null
  }
  const origin = parseWebOrigin(params.webOrigin ?? ARROW_WEB_ORIGIN)
  if (origin === null) return null
  try {
    const url = new URL(`/clinical-review/${params.patientSlug}`, origin)
    url.searchParams.set('practice', params.orgSlug)
    if (url.origin !== origin) return null
    return url.toString()
  } catch {
    return null
  }
}
