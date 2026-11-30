import type { FocusSetId, FocusSetSide } from '@quiver/types'
import { DEFINITIONS, type DefinitionId } from './catalog.js'
import type { FocusSetLike } from './graph.js'
import { REMOVED_DEFINITION_IDS } from './removedDefinitionIds.js'
import type { DefinitionEntry } from './schema.js'

export type FocusSetItemConfig = {
  readonly rank: number
  readonly label: string
  readonly ids: readonly DefinitionId[]
  readonly note: string
}

export type FocusSetConfig = {
  readonly id: FocusSetId
  readonly label: string
  readonly side: FocusSetSide
  readonly items: readonly FocusSetItemConfig[]
}

/**
 * Explicit, ordered focus-set membership for the Metric definitions map.
 * Follows the explicit-list pattern in `surfaces.ts` so new catalog entries
 * never land in a focus set by prefix.
 */
export const FOCUS_SETS: readonly FocusSetConfig[] = [
  {
    id: 'performance-4-5',
    label: 'Performance 4-5',
    side: 'business',
    items: [
      {
        rank: 1,
        label: 'Available new',
        ids: ['vcp.avail-new'],
        note: 'Booked private-pay new-patient count for the month; unmapped and audiogram-only tests count as private.',
      },
      {
        rank: 2,
        label: 'Help rate',
        ids: ['vcp.close-rate'],
        note: 'Share of new patients with a hearing-aid sale within 90 days of their first test, net of close reversals posted in the window.',
      },
      {
        rank: 3,
        label: 'Repurchase',
        ids: ['vcp.repurchase-rate'],
        note: 'Share of repurchase opportunities with a hearing-aid sale within 90 days of the test, net of close reversals posted in the window.',
      },
      {
        rank: 4,
        label: 'ATP',
        ids: ['vcp.atp'],
        note: 'Pooled average net pre-tax price of qualifying hearing-aid invoices across all payers, weighted by delivered share.',
      },
      {
        rank: 5,
        label: 'Capacity',
        ids: ['vcp.utilization'],
        note: 'Used provider hours divided by available provider hours (null when available hours are zero).',
      },
    ],
  },
  {
    id: 'care-4-5',
    label: 'Care 4-5',
    side: 'clinical',
    items: [
      {
        rank: 1,
        label: 'Patient satisfaction',
        ids: [],
        note: 'Not yet defined in the metric registry.',
      },
      {
        rank: 2,
        label: 'Bullseye heat map',
        ids: [],
        note: 'Clinical chart exists; not yet defined in the metric registry.',
      },
      {
        rank: 3,
        label: '% of database in lifetime tracking',
        ids: [],
        note: 'Not yet defined in the metric registry.',
      },
      {
        rank: 4,
        label: 'Wear time tracking',
        ids: [],
        note: 'Not yet defined in the metric registry.',
      },
      {
        rank: 5,
        label: 'Socialization change',
        ids: [],
        note: 'Not yet defined in the metric registry.',
      },
    ],
  },
] as const satisfies readonly FocusSetConfig[]

/**
 * Validate that every id referenced by every focus set exists in the catalog,
 * is not removed, and has `kind === 'kpi'`, with unique ranks and unique ids per item.
 * Empty `ids: []` items are explicitly allowed ("Not yet defined").
 */
export function validateFocusSets(
  focusSets: readonly FocusSetLike[],
  definitions: readonly Pick<DefinitionEntry, 'id' | 'kind'>[] = DEFINITIONS,
  removedIds: readonly Pick<
    (typeof REMOVED_DEFINITION_IDS)[number],
    'id'
  >[] = REMOVED_DEFINITION_IDS,
): string[] {
  const errors: string[] = []
  const byId = new Map(definitions.map((d) => [d.id, d]))
  const removed = new Set<string>(removedIds.map((entry) => entry.id))
  const seenSetIds = new Set<string>()

  for (const focusSet of focusSets) {
    if (seenSetIds.has(focusSet.id)) {
      errors.push(`Duplicate focus set id: ${focusSet.id}`)
    }
    seenSetIds.add(focusSet.id)

    const seenRanks = new Set<number>()
    for (const item of focusSet.items) {
      if (!Number.isInteger(item.rank) || item.rank <= 0) {
        errors.push(`${focusSet.id}: invalid rank ${item.rank} on "${item.label}"`)
      } else if (seenRanks.has(item.rank)) {
        errors.push(`${focusSet.id}: duplicate rank ${item.rank}`)
      }
      seenRanks.add(item.rank)

      if (item.label.trim().length === 0) {
        errors.push(`${focusSet.id} #${item.rank}: empty item label`)
      }

      const seenItemIds = new Set<string>()
      for (const id of item.ids) {
        if (seenItemIds.has(id)) {
          errors.push(`${focusSet.id} #${item.rank} (${item.label}): duplicate id ${id}`)
          continue
        }
        seenItemIds.add(id)

        if (removed.has(id)) {
          errors.push(`${focusSet.id} #${item.rank} (${item.label}): removed id ${id}`)
          continue
        }

        const entry = byId.get(id)
        if (entry == null) {
          errors.push(`${focusSet.id} #${item.rank} (${item.label}): missing definition ${id}`)
          continue
        }

        if (entry.kind !== 'kpi') {
          errors.push(
            `${focusSet.id} #${item.rank} (${item.label}): ${id} has kind "${entry.kind}", expected "kpi"`,
          )
        }
      }
    }
  }

  return errors
}
