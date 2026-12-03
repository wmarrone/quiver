import type { ScreenDataSource } from '@quiver/care-presenter'
import type { StaffScreenDataSourceDeps } from '@/features/presenter/staffScreenRegistry'
import { unaidedResultsStore, type UnaidedResultsStore } from './unaidedResultsStore'

/**
 * Staff-only `ScreenDataSource` factory for P02 (`p02-unaided-results`, QVR-224).
 * Subscribes to the same single `unaidedResultsStore` entry used by `ResultsStepPanel`
 * so the wall and provider panel always share one fetch, one poll timer, and one opt-in toggle.
 */
export function createP02UnaidedResultsDataSource(
  deps: StaffScreenDataSourceDeps,
  store: UnaidedResultsStore = unaidedResultsStore,
): ScreenDataSource {
  return {
    subscribe(ctx, onData) {
      return store.subscribePresenter(
        {
          patientSlug: ctx.patientSlug,
          visitSlug: ctx.visitSlug,
          xOrgContext: deps.getXOrgContext(),
          client: deps.client,
        },
        (payload) => onData(payload),
      )
    },
  }
}
