import type { ApiClient } from '@quiver/api-client'
import {
  P02_UNAIDED_RESULTS_SCREEN_ID,
  type PresentableScreen,
  type ScreenDataSource,
} from '@quiver/care-presenter'
import { createP02UnaidedResultsDataSource } from '@/features/careWorkspace/p02UnaidedResultsSource'

export interface StaffScreenDataSourceDeps {
  client: ApiClient
  getXOrgContext: () => string | undefined
}

export interface StaffScreenDataSourceEntry {
  screenKey: string
  createDataSource: (deps: StaffScreenDataSourceDeps) => ScreenDataSource
}

/**
 * Staff-only data-source adapters attached on top of `SCREEN_REGISTRY` inside `apps/web`.
 * Downstream Care screen cards register their adapters here without importing
 * `@quiver/api-client` inside `packages/care-presenter` or `apps/care` (QVR-268-AC5a, AC5b).
 */
export const STAFF_SCREEN_DATA_SOURCE_ENTRIES: readonly StaffScreenDataSourceEntry[] = [
  {
    screenKey: P02_UNAIDED_RESULTS_SCREEN_ID,
    createDataSource: (deps) => createP02UnaidedResultsDataSource(deps),
  },
]

export interface BuildStaffScreenRegistryOptions {
  /** When false (default), non-test Care screens are hidden behind the rollout gate (QVR-268-AC1c). */
  careScreensEnabled?: boolean
}

/**
 * Attaches staff-side `dataSource` adapters onto a base screen registry and applies the Care-screen
 * rollout gate. Fails loudly on duplicate keys, unknown keys, or attempts to overwrite a screen's
 * existing `dataSource`.
 */
export function buildStaffScreenRegistry(
  baseRegistry: readonly PresentableScreen[],
  deps: StaffScreenDataSourceDeps,
  entries: readonly StaffScreenDataSourceEntry[] = STAFF_SCREEN_DATA_SOURCE_ENTRIES,
  options: BuildStaffScreenRegistryOptions = {},
): PresentableScreen[] {
  const seenBaseKeys = new Set<string>()
  for (const screen of baseRegistry) {
    if (seenBaseKeys.has(screen.key)) {
      throw new Error(`Duplicate base presenter screen key: "${screen.key}"`)
    }
    seenBaseKeys.add(screen.key)
  }

  const entryByKey = new Map<string, StaffScreenDataSourceEntry>()
  for (const entry of entries) {
    if (entryByKey.has(entry.screenKey)) {
      throw new Error(`Duplicate staff screen data-source entry key: "${entry.screenKey}"`)
    }
    if (!seenBaseKeys.has(entry.screenKey)) {
      throw new Error(
        `Staff screen data-source entry references unknown screen: "${entry.screenKey}"`,
      )
    }
    entryByKey.set(entry.screenKey, entry)
  }

  const careScreensEnabled = options.careScreensEnabled === true
  const out: PresentableScreen[] = []
  for (const screen of baseRegistry) {
    const entry = entryByKey.get(screen.key)
    if (entry != null && screen.dataSource != null) {
      throw new Error(
        `Staff screen data-source entry cannot override existing dataSource on "${screen.key}"`,
      )
    }
    if (!screen.isTestScreen && !careScreensEnabled) {
      continue
    }
    if (entry != null) {
      out.push({ ...screen, dataSource: entry.createDataSource(deps) })
    } else {
      out.push(screen)
    }
  }
  return out
}
