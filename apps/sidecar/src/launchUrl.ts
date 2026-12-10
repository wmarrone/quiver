import { ARROW_WEB_ORIGIN } from './runtimeConfig.js'

/** Matches @quiver/types slugField: 1–24 ASCII alphanumeric characters. */
const LAUNCH_SLUG_RE = /^[a-z0-9]{1,24}$/i

export const CLINICAL_REVIEW_PATH_PREFIX = '/clinical-review/'

export function isValidLaunchSlug(candidate: unknown): candidate is string {
  return typeof candidate === 'string' && LAUNCH_SLUG_RE.test(candidate)
}

export function parseHttpOrigin(candidate: string): string | null {
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.origin
  } catch {
    return null
  }
}

function buildArrowCareLaunchUrl(params: {
  path: string
  orgSlug: string
  webOrigin?: string
}): string | null {
  if (!isValidLaunchSlug(params.orgSlug)) return null
  const origin = parseHttpOrigin(params.webOrigin ?? ARROW_WEB_ORIGIN)
  if (origin === null) return null
  try {
    const url = new URL(params.path, origin)
    url.searchParams.set('practice', params.orgSlug)
    if (url.origin !== origin) return null
    return url.toString()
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
  if (!isValidLaunchSlug(params.patientSlug) || !isValidLaunchSlug(params.visitSlug)) {
    return null
  }
  return buildArrowCareLaunchUrl({
    path: `${CLINICAL_REVIEW_PATH_PREFIX}${params.patientSlug}/visits/${params.visitSlug}`,
    orgSlug: params.orgSlug,
    webOrigin: params.webOrigin,
  })
}

export function buildPatientChartLaunchUrl(params: {
  patientSlug: string
  orgSlug: string
  webOrigin?: string
}): string | null {
  if (!isValidLaunchSlug(params.patientSlug)) return null
  return buildArrowCareLaunchUrl({
    path: `${CLINICAL_REVIEW_PATH_PREFIX}${params.patientSlug}`,
    orgSlug: params.orgSlug,
    webOrigin: params.webOrigin,
  })
}
