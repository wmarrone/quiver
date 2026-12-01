import type { PresentableScreen, ScreenViewModel } from '../../contract'
import {
  P01BeforeTestingNotReady,
  P01BeforeTestingProviderCallout,
  P01BeforeTestingRender,
} from './P01BeforeTestingView'

const PROVIDER_NOTES_BULLETS: readonly string[] = [
  'Confirm there is no medical-referral hold from the intake review before starting.',
  'If a family member is with the patient, invite them to follow along.',
  "Explain that today's testing gives one clear Speech Access Score, that we'll agree their own real-world listening goals together, and that their Care Report follows their hearing care across 12 dimensions over time. Don't promise a personal target before fitting.",
]

/**
 * Arrow Care P01 — Before testing (QVR-225).
 *
 * Permanent public screen key ('p01-before-testing') recorded in care_presenter_screen_shown;
 * never rename once shipped (a later version uses a new key).
 * patientSafe sign-off: Flo (6f6e2a8b) following Mark's option (b) ruling (581a56fc).
 */
export const p01BeforeTestingScreen: PresentableScreen = {
  key: 'p01-before-testing',
  name: 'Before testing',
  description: 'Explain how hearing will be measured before audiometric testing.',
  previewViewModel: { readiness: 'ready' },
  patientSafe: true,
  appliesTo: [],
  sortOrder: 10,
  enabled: true,
  providerNotes: PROVIDER_NOTES_BULLETS.map((bullet) => `• ${bullet}`).join(' '),
  isTestScreen: false,
  readiness: () => 'ready',
  buildViewModel: (): ScreenViewModel => ({ readiness: 'ready' }),
  Render: P01BeforeTestingRender,
  NotReady: P01BeforeTestingNotReady,
  ProviderTools: P01BeforeTestingProviderCallout,
}
