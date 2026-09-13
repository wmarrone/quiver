/**
 * File-level waits (architecture §4). Synthetic records only — do not read
 * `cdr_inbound_file.status` (`ok` | `failed`) or unpopulated window columns.
 */

export type SyntheticWindowStatus = 'pending' | 'consumed' | 'gap'

export type SyntheticWindow = {
  kind: string
  windowFrom: Date
  status: SyntheticWindowStatus
}

/**
 * Remaining pending ages to `gap` so one missing night cannot block forever.
 * Clock is `now − windowFrom` (the night key, UTC midnight from `delivery_id`),
 * not first-import time. Not a platform setting.
 */
export const PENDING_AGES_TO_GAP_MS = 14 * 24 * 60 * 60 * 1000

/**
 * Gate-open setter is Phase 5. Open only when a feed patient import applied ≥1
 * patient row. A header-only `ok` drop (`rowCount=0`) must not open the gate.
 * This is not “`cdr_patient` nonempty.”
 */
export function patientCsvGateShouldOpen(appliedPatientRowCount: number): boolean {
  return appliedPatientRowCount >= 1
}

export function isPatientCsvGateOpen(patientCsvImportedAt: Date | null | undefined): boolean {
  return patientCsvImportedAt != null
}

/** Soft clinic/staff miss must not close the gate — the gate is file-level, not catalog-full. */
export function softCatalogMissClosesPatientCsvGate(): boolean {
  return false
}

/**
 * Same-night “the parent file for this window is not yet consumed.”
 * Phase 5 is the first consumer. Wait only while a parent window exists and
 * is still pending. `null` is proceed: observed send-empty / header-only
 * inbound yields zero practice slices, so there is no synthetic window.
 * Waiting on omit/empty would block forever.
 */
export function parentFileWait(
  parentStatus: SyntheticWindowStatus | null | undefined,
): 'wait' | 'proceed' {
  if (parentStatus === 'pending') return 'wait'
  return 'proceed'
}

/** Newer window must not be consumed until every older pending window is consumed or gap. */
export function canConsumeWindow(
  windows: readonly SyntheticWindow[],
  candidate: Pick<SyntheticWindow, 'kind' | 'windowFrom'>,
): boolean {
  return !windows.some(
    (w) =>
      w.kind === candidate.kind &&
      w.windowFrom.getTime() < candidate.windowFrom.getTime() &&
      w.status === 'pending',
  )
}

/** Marks pending windows `gap` once they are ≥14 days past the night key. */
export function agePendingWindows(
  windows: readonly SyntheticWindow[],
  now: Date,
  maxAgeMs: number = PENDING_AGES_TO_GAP_MS,
): SyntheticWindow[] {
  return windows.map((w) => {
    if (w.status !== 'pending') return w
    if (now.getTime() - w.windowFrom.getTime() < maxAgeMs) return w
    return { ...w, status: 'gap' }
  })
}

/**
 * One orphaned row does not defer a whole file: apply N−1, leave the window
 * unconsumed while hard-edge pending remains.
 */
export function fileApplyOutcome(opts: {
  rowCount: number
  hardEdgeMisses: number
  rowErrors?: number
}): { applied: number; windowConsumed: boolean } {
  const misses = Math.min(opts.hardEdgeMisses, opts.rowCount)
  const errors = Math.min(Math.max(opts.rowErrors ?? 0, 0), opts.rowCount - misses)
  const applied = opts.rowCount - misses - errors
  return { applied, windowConsumed: misses === 0 }
}
