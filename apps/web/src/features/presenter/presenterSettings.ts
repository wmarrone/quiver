import {
  SCREEN_REGISTRY,
  includeTestScreensFor,
  listPresentable,
  type PresentableScreen,
  type ScreenInput,
} from '@quiver/care-presenter'
import { getAppEnv } from '@/lib/env'

/** The wall window's name. The same name reuses one wall window per computer (AC-18, AC-45). */
export const WALL_WINDOW_NAME = 'quiver-care-wall'
export const WALL_WINDOW_FEATURES = 'popup=yes,width=1280,height=720'

export function presenterIncludesTestScreens(): boolean {
  return includeTestScreensFor(getAppEnv())
}

/** Screens the provider may present in this build (AC-01, AC-02, AC-04, AC-74). */
export function presentableScreens(
  includeTestScreens: boolean = presenterIncludesTestScreens(),
  registry: readonly PresentableScreen[] = SCREEN_REGISTRY,
): PresentableScreen[] {
  return listPresentable(registry, { includeTestScreens })
}

/**
 * The harmless label a test screen draws so two sessions can be told apart (AC-76). It carries the
 * session's pairing marker, which is random per session, so it differs between sessions.
 */
export function testSessionLabelFor(marker: string | null | undefined): string {
  return marker == null || marker === '' ? 'Test Session' : `Test Session ${marker}`
}

export function screenInputFor(data: unknown, marker?: string | null): ScreenInput {
  return { data, testSessionLabel: testSessionLabelFor(marker) }
}

/** Non-PHI handles kept across a provider reload (AC-60). Never a name, date, or screen content. */
export const PRESENTER_STORAGE_KEY = 'quiver.presenter.session'

/** Customer clinical-review route for the presenter view of one patient. */
export function presenterViewPath(patientSlug: string): string {
  return `/clinical-review/${encodeURIComponent(patientSlug)}/present`
}

/** Customer clinical-review route for one visit's Arrow Care workspace (QVR-268). */
export function visitWorkspacePath(patientSlug: string, visitSlug: string): string {
  return `/clinical-review/${encodeURIComponent(patientSlug)}/visits/${encodeURIComponent(visitSlug)}`
}

/** A chart (`/clinical-review/<slug>`) or the NOAH patient page (`/clinical-review/noah/<slug>`). */
const PATIENT_ROUTE =
  /^(?:\/admin\/orgs\/[^/]+)?\/clinical-review\/(?:noah\/([^/]+)|([a-z0-9]{24}))(?:\/|$)/

/** The patient a clinical-review path is about, or null for list pages and other areas (AC-42). */
export function patientSlugFromPath(pathname: string): string | null {
  const m = PATIENT_ROUTE.exec(pathname)
  const raw = m?.[1] ?? m?.[2]
  if (raw == null) return null
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/**
 * The operator's view of a practice's chart. Presenter mode is a customer clinical capability, and
 * its view lives on the customer route, so it is not offered here.
 */
export function isAdminClinicalPath(pathname: string): boolean {
  return pathname.startsWith('/admin/')
}
