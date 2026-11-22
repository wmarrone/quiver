import type { ComponentType } from 'react'
import type { CarePresenterReadiness } from '@quiver/types'

/** Who the screen's data belongs to. The presenter does not interpret it (C14). */
export interface ScreenDataContext {
  patientSlug: string
  visitSlug: string
}

/**
 * C14: where a screen's data comes from. The host subscribes while a session is open and re-renders
 * the live screen in place when `onData` fires. A screen with no source never updates on its own.
 */
export interface ScreenDataSource {
  subscribe(ctx: ScreenDataContext, onData: (data: unknown) => void): () => void
}

/** What a screen is given to decide readiness and build the wall view model. */
export interface ScreenInput {
  /** Data the host has for this screen. Opaque to the presenter. */
  data: unknown
  /** Harmless non-PHI label so tests can prove sessions are isolated (AC-76, Flo-11). */
  testSessionLabel: string
}

export type ScreenViewModel = Record<string, unknown> & { readiness: CarePresenterReadiness }

export interface PresentableScreenProps {
  viewModel: ScreenViewModel
}

/**
 * The presentable-screen contract (spec section 5, C1 to C14). The presenter depends only on this
 * shape, so adding, changing, or retiring a screen is one entry in a registry (BR-6, R3.5).
 */
export interface PresentableScreen {
  /** Stable machine key. Recorded in the shown-screens record. */
  key: string
  /** C1: short, unique, patient-friendly name. */
  name: string
  /** C2: one line on what the screen is for and when to use it. */
  description: string
  /** C3: sample view model the provider's preview renders. Provider screen only. */
  previewViewModel: ScreenViewModel
  /** C4: confirmed free of provider-only content. A screen that is not marked cannot go live. */
  patientSafe: boolean
  /** C10: appointment type keys this screen is meant for. Empty means every visit type. */
  appliesTo: readonly string[]
  /** Position in the suggested order. */
  sortOrder: number
  /** C13: false withdraws the screen without any change to the presenter. */
  enabled: boolean
  /** C11: provider-only talking points. Never sent to the wall. */
  providerNotes?: string
  /** Built-in test screen (section 9.17). */
  isTestScreen: boolean
  /** C8: Ready, Not ready, or Not applicable for this patient and visit. */
  readiness(input: ScreenInput): CarePresenterReadiness
  /** Builds the patient-safe model pushed to the wall. Must carry the readiness. */
  buildViewModel(input: ScreenInput): ScreenViewModel
  /** C5, C6, C12: patient content only. The seam draws the patient label around it (AC-79). */
  Render: ComponentType<PresentableScreenProps>
  /** C7: plain-wording state for information that is not available yet. */
  NotReady: ComponentType<PresentableScreenProps>
  /** C14: optional live data. The presenter view never names a screen to push data into it. */
  dataSource?: ScreenDataSource
  /** Provider-only controls for this screen. Never sent to the wall. */
  ProviderTools?: ComponentType
}

export interface ScreenFilterOptions {
  /** Test screens are only offered in test and demo use (AC-74). */
  includeTestScreens: boolean
}

/** AC-01, AC-02, AC-04: only a complete, patient-safe, switched-on screen is presentable. */
export function isPresentable(screen: PresentableScreen, options: ScreenFilterOptions): boolean {
  if (screen.isTestScreen && !options.includeTestScreens) return false
  if (screen.name.trim() === '') return false
  if (screen.description.trim() === '') return false
  if (screen.previewViewModel == null) return false
  if (!screen.patientSafe) return false
  if (!screen.enabled) return false
  return true
}

/** Presentable screens in suggested-order position (all visit types). */
export function listPresentable(
  registry: readonly PresentableScreen[],
  options: ScreenFilterOptions,
): PresentableScreen[] {
  return registry
    .filter((s) => isPresentable(s, options))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key))
}

export function findPresentable(
  registry: readonly PresentableScreen[],
  key: string,
  options: ScreenFilterOptions,
): PresentableScreen | null {
  return listPresentable(registry, options).find((s) => s.key === key) ?? null
}
