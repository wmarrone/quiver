import {
  SCREEN_REGISTRY,
  WallApp,
  includeTestScreensFor,
  resolvePeerOrigin,
} from '@quiver/care-presenter'

/**
 * The presenter wall entry (QVR-213). It is the whole page on `/present`: no guest `App`, no
 * router, no API client. It pairs only with the staff app origin from build config.
 */
export default function PresenterWall() {
  let staffOrigin: string
  try {
    staffOrigin = resolvePeerOrigin({
      configured: import.meta.env.VITE_STAFF_APP_ORIGIN,
      devDefault: 'http://localhost:5173',
      isDev: import.meta.env.DEV,
      name: 'VITE_STAFF_APP_ORIGIN',
    })
  } catch {
    // A plain, patient-safe fallback. The wall never explains configuration to a patient.
    return <div style={{ minHeight: '100vh', background: '#fff' }} />
  }
  return (
    <WallApp
      staffOrigin={staffOrigin}
      registry={SCREEN_REGISTRY}
      includeTestScreens={includeTestScreensFor(import.meta.env.VITE_APP_ENV ?? 'dev')}
    />
  )
}
