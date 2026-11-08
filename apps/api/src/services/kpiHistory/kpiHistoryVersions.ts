/** Bump this when the stored month math changes. The nightly job then recomputes every stale month. */
export const KPI_HISTORY_COMPUTATION_VERSION = 1

/** Stored location rows for one month are not on a single version, so the practice total was not written. */
export class KpiHistoryMixedVersionError extends Error {
  constructor() {
    super('KPI history month has more than one stored version')
    this.name = 'KpiHistoryMixedVersionError'
  }
}
