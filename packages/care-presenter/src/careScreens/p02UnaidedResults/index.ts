import type { PresentableScreen } from '../../contract'
import { P02UnaidedResultsNotReady, P02UnaidedResultsRender } from './P02UnaidedResultsView'
import {
  P02_PREVIEW_VIEW_MODEL,
  P02_WALL_VIEW_MODEL_KEYS,
  buildP02ViewModel,
  formatOlderResultBanner,
  p02Readiness,
} from './p02ViewModel'

const PROVIDER_NOTES_BULLETS: readonly string[] = [
  'Share the overall score in plain language before walking through each ear.',
  'Connect the results back to the listening situations the patient cares about most.',
  'Do not promise a personal target score before fitting; review any medical findings or clinical details in the provider workspace.',
]

/**
 * Arrow Care P02 — Your Results (QVR-224).
 *
 * Permanent public screen key ('p02-unaided-results') recorded in care_presenter_screen_shown;
 * never rename once shipped (a later version uses a new key).
 * `dataSource` is injected in `apps/web` so `packages/care-presenter` stays free of `@quiver/api-client`.
 */
export const p02UnaidedResultsScreen: PresentableScreen = {
  key: 'p02-unaided-results',
  name: 'Your Results',
  description: "Present today's unaided hearing results and Speech Access Score to the patient.",
  previewViewModel: P02_PREVIEW_VIEW_MODEL,
  patientSafe: true,
  appliesTo: ['testing', 'test_and_fit'],
  sortOrder: 20,
  enabled: true,
  providerNotes: PROVIDER_NOTES_BULLETS.map((bullet) => `• ${bullet}`).join(' '),
  isTestScreen: false,
  readiness: p02Readiness,
  buildViewModel: buildP02ViewModel,
  Render: P02UnaidedResultsRender,
  NotReady: P02UnaidedResultsNotReady,
}

export { P02_WALL_VIEW_MODEL_KEYS, formatOlderResultBanner }
