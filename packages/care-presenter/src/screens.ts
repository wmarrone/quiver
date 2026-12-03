import type { PresentableScreen } from './contract'
import { p01BeforeTestingScreen } from './careScreens/p01BeforeTesting'
import { p02UnaidedResultsScreen } from './careScreens/p02UnaidedResults'
import { TEST_SCREENS } from './testScreens/testScreens'

/**
 * Real Care screens (P01 to P09 and later) are added here, one entry each, once a screen meets the
 * contract and its owner has signed it patient-safe (open question Q6). Nothing else changes.
 */
export const CARE_SCREENS: readonly PresentableScreen[] = [
  p01BeforeTestingScreen,
  p02UnaidedResultsScreen,
]

/** The full registry shared by the provider presenter view and the wall window. */
export const SCREEN_REGISTRY: readonly PresentableScreen[] = [...CARE_SCREENS, ...TEST_SCREENS]

/**
 * Test screens are offered everywhere except production (AC-74), until the owner decides how
 * they should be handled there. `appEnv` is the build-time env name (`prod` in the release build).
 */
export function includeTestScreensFor(appEnv: string): boolean {
  return appEnv !== 'prod'
}
