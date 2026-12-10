import type { ArrowMatch } from './arrowContract.js'

const SYNC_UNAVAILABLE_COPY = 'Last sync time unavailable.'
const SYNC_PROBLEM_COPY = 'The last sync had a problem. New bookings may be delayed.'
const SYNC_JUST_NOW_COPY = 'Last synced just now.'

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000

function formatRelativeAge(deltaMs: number): string {
  if (deltaMs < MINUTE_MS) return SYNC_JUST_NOW_COPY
  if (deltaMs < HOUR_MS) {
    const mins = Math.floor(deltaMs / MINUTE_MS)
    return mins === 1 ? 'Last synced 1 minute ago.' : `Last synced ${mins} minutes ago.`
  }
  if (deltaMs < DAY_MS) {
    const hours = Math.floor(deltaMs / HOUR_MS)
    return hours === 1 ? 'Last synced 1 hour ago.' : `Last synced ${hours} hours ago.`
  }
  const days = Math.floor(deltaMs / DAY_MS)
  return days === 1 ? 'Last synced 1 day ago.' : `Last synced ${days} days ago.`
}

/**
 * Format the clinic sync freshness line across one or more matched orgs.
 * Deduplicates by orgSlug; mixed [succeeded, null] uses the problem copy.
 */
export function formatLastSyncLine(
  matches: readonly ArrowMatch[],
  nowMs: number = Date.now(),
): string {
  const seen = new Set<string>()
  const distinct: ArrowMatch[] = []
  for (const match of matches) {
    if (!seen.has(match.orgSlug)) {
      seen.add(match.orgSlug)
      distinct.push(match)
    }
  }
  if (distinct.length === 0) return SYNC_UNAVAILABLE_COPY
  const allNull = distinct.every((m) => (m.lastSyncStatus ?? null) === null)
  if (allNull) return SYNC_UNAVAILABLE_COPY

  let oldestMs = Number.POSITIVE_INFINITY
  for (const m of distinct) {
    if (m.lastSyncStatus !== 'succeeded' || typeof m.lastSyncAt !== 'string') {
      return SYNC_PROBLEM_COPY
    }
    const parsed = Date.parse(m.lastSyncAt)
    if (Number.isNaN(parsed)) return SYNC_PROBLEM_COPY
    if (parsed < oldestMs) oldestMs = parsed
  }

  return formatRelativeAge(nowMs - oldestMs)
}

/** Single DOM builder for the clinic sync freshness line shared by panelShell and launchSlot. */
export function createLastSyncElement(doc: Document, lastSyncLine: string): HTMLParagraphElement {
  const syncEl = doc.createElement('p')
  syncEl.className = 'quiver-last-sync'
  syncEl.dataset.quiverLastSync = ''
  syncEl.textContent = lastSyncLine
  return syncEl
}
