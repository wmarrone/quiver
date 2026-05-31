/** Parse `Retry-After` (seconds or HTTP-date) into milliseconds to wait. */
export function parseRetryAfterMs(headers: { get(name: string): string | null }): number | null {
  const raw = headers.get('Retry-After') ?? headers.get('retry-after')
  if (raw == null || raw.trim() === '') return null

  const seconds = Number(raw)
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000)
  }

  const dateMs = Date.parse(raw)
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now())
  }

  return null
}

/** Backoff for 429 when Suno does not send Retry-After (cap 60s). */
export function rateLimitBackoffMs(attempt: number): number {
  const base = Math.min(2000 * 2 ** attempt, 60_000)
  return base + Math.floor(Math.random() * 500)
}

export function serverBackoffMs(attempt: number): number {
  const base = Math.min(1000 * 2 ** attempt, 8000)
  return base + Math.floor(Math.random() * 250)
}
