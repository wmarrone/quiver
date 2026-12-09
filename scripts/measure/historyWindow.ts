/** 90-day git window anchored to a committer timestamp, inclusive of that commit. */

const DAY_MS = 24 * 60 * 60 * 1000

export function formatUtcSeconds(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19) + 'Z'
}

export function parseUtcTimestamp(value: string): number {
  const trimmed = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    throw new Error('commit date must be a UTC timestamp')
  }
  const ms = Date.parse(trimmed)
  if (Number.isNaN(ms)) throw new Error('commit date must be a UTC timestamp')
  return ms
}

/** `--since` is 90 UTC days before the commit. `--until` is one second after it. */
export function gitLogSinceArgs(commitDateIso: string): { since: string; until: string } {
  const head = parseUtcTimestamp(commitDateIso)
  return {
    since: formatUtcSeconds(head - 90 * DAY_MS),
    until: formatUtcSeconds(head + 1000),
  }
}
