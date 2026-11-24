import type { NoahReadableFamilyId } from '@quiver/types'

/** A recorded element and the aliases it is recorded under. Exact, case-sensitive names. */
export type NoahReadableElementSpec = { id: string; names: readonly string[] }

export type NoahReadableFamilySection =
  /** One labeled value per element, read from the first element at `at`. */
  | { kind: 'fields'; at: readonly string[]; fields: readonly NoahReadableElementSpec[] }
  /** One row per `rowName` element at `at`, whether it occurs once or repeats. */
  | {
      kind: 'table'
      at: readonly string[]
      rowName: string
      columns: readonly NoahReadableElementSpec[]
      maxRows?: number
    }

/**
 * A family view is data, not code. It names recorded elements only; every
 * label comes from `noahRecordTreeLabels.ts`, and the title from the type name.
 */
export type NoahReadableFamilyDescriptor = {
  id: NoahReadableFamilyId
  /** Exact recorded root names. */
  roots: readonly string[]
  sections: readonly NoahReadableFamilySection[]
}

export const NOAH_READABLE_FAMILIES: Readonly<
  Partial<Record<NoahReadableFamilyId, NoahReadableFamilyDescriptor>>
> = {}
