export type FeedFilePassResult = {
  reachedEof: boolean
  applied: number
  deferred: number
  rowErrors: number
  unattached: number
  skipped: number
  lastProcessedRow: number | null
  headerError: string | null
}

export type FeedPassCounters = {
  applied: number
  deferred: number
  rowErrors: number
  unattached: number
  skipped: number
  lastProcessedRow: number | null
}

export function emptyFeedFilePassResult(): FeedFilePassResult {
  return {
    reachedEof: false,
    applied: 0,
    deferred: 0,
    rowErrors: 0,
    unattached: 0,
    skipped: 0,
    lastProcessedRow: null,
    headerError: null,
  }
}

/** Seed this-pass counters from the file row. A null cursor is a re-walk from row 0. */
export function seedFeedPassCounters(file: {
  importCursorRow: number | null
  appliedRowCount?: number | null
  deferredRowCount?: number | null
  rowErrorCount?: number | null
  unattachedRowCount?: number | null
}): FeedPassCounters {
  if (file.importCursorRow == null) {
    return {
      applied: 0,
      deferred: 0,
      rowErrors: 0,
      unattached: 0,
      skipped: 0,
      lastProcessedRow: null,
    }
  }
  const applied = file.appliedRowCount ?? 0
  const deferred = file.deferredRowCount ?? 0
  const rowErrors = file.rowErrorCount ?? 0
  const unattached = file.unattachedRowCount ?? 0
  const prefixRows = file.importCursorRow + 1
  return {
    applied,
    deferred,
    rowErrors,
    unattached,
    skipped: Math.max(0, prefixRows - applied - deferred - rowErrors - unattached),
    lastProcessedRow: file.importCursorRow,
  }
}

export function cloneFeedPassCounters(c: FeedPassCounters): FeedPassCounters {
  return { ...c }
}

export function toFeedFilePassResult(
  counters: FeedPassCounters,
  extra: { reachedEof: boolean; headerError: string | null },
): FeedFilePassResult {
  return {
    reachedEof: extra.reachedEof,
    applied: counters.applied,
    deferred: counters.deferred,
    rowErrors: counters.rowErrors,
    unattached: counters.unattached,
    skipped: counters.skipped,
    lastProcessedRow: counters.lastProcessedRow,
    headerError: extra.headerError,
  }
}

/**
 * After a complete pass: mid-file cursor is only for budget resume.
 * Deferred / unconsumed EOF must null the cursor so the next tick re-walks.
 */
export function eofImportPersist(opts: {
  headerError: boolean
  agedGap: boolean
  deferred: number
  windowConsumed: boolean
  canConsume: boolean
}): { importStatus: 'importing' | 'consumed' | 'gap'; resetCursor: boolean } {
  if (opts.headerError || opts.agedGap) {
    return { importStatus: 'gap', resetCursor: true }
  }
  if (opts.deferred > 0 || !opts.windowConsumed || !opts.canConsume) {
    return { importStatus: 'importing', resetCursor: true }
  }
  return { importStatus: 'consumed', resetCursor: false }
}

/**
 * Billing files held for 6a must not age from the night key. Age only after the
 * remap stamp and only for windows that have already been `importing`.
 */
export function shouldAgeBillingWindowFromNightKey(opts: {
  billingIdsRemappedAt: Date | null | undefined
  importStatus: string | null | undefined
  reprocessRequestedAt?: Date | null
  importedAt?: Date | null
}): boolean {
  if (
    opts.reprocessRequestedAt != null &&
    (opts.importedAt == null || opts.importedAt.getTime() <= opts.reprocessRequestedAt.getTime())
  ) {
    return false
  }
  return opts.billingIdsRemappedAt != null && opts.importStatus != null
}

/**
 * Hearing-aid files must not age from the night key. Sep 4 backfill sat with
 * `import_status` null; the first persist writes `importing`, and a later tick
 * would otherwise age from 2026-09-04 and `gap` leftover unique columns.
 * Accepted cost (R0): a night that stays `importing` because sale/line FKs
 * never resolve never becomes `gap`; `canConsumeWindow` still sees that
 * pending window; after the remap stamp the file still counts toward the full
 * lease. Overlay on later nights still applies. Visible on the pipeline card
 * (`importing` + deferred count) — not silent. Revisit when an HA file blocks
 * later consume past the next remap window, or when aging can start from
 * first persist (not the night key). `importStatus` is unused — kept so
 * callers pass the file row the same way as billing.
 */
export function shouldAgeHearingAidWindowFromNightKey(_opts: {
  importStatus: string | null | undefined
}): boolean {
  return false
}

export function feedThreeCountOk(opts: {
  rowCount: number
  applied: number
  deferred: number
  rowErrors: number
  unattached: number
  skipped: number
}): boolean {
  return (
    opts.rowCount ===
    opts.applied + opts.deferred + opts.rowErrors + opts.unattached + opts.skipped
  )
}

/** EOF leftovers: walked, cursor cleared, still importing. Not drain work. */
export function isHeldFeedImport(file: {
  importStatus?: string | null
  importCursorRow?: number | null
}): boolean {
  return file.importStatus === 'importing' && file.importCursorRow == null
}
