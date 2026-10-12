export const NOAH_ES_API_ROUTES = [
  'app-connection',
  'patients',
  'sessions',
  'actions',
  'event-subscription',
  'event-resource',
] as const

export type NoahEsApiRoute = (typeof NOAH_ES_API_ROUTES)[number]

const HEADER_VALUE = /^[A-Za-z0-9:., +-]{1,64}$/
const MAX_KEYS = 64

const seen = new Map<string, true>()

export function resetNoahEsDeprecationDedupe(): void {
  seen.clear()
}

function safeHeader(value: string | null): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  return HEADER_VALUE.test(trimmed) ? trimmed : 'rejected'
}

/**
 * One log line per (target, route, deprecated, sunset). The map holds at most 64 keys.
 * `Noah-Sunset-Date` is not parsed.
 */
export function noteNoahEsDeprecationHeaders(
  response: { headers: { get(name: string): string | null }; status: number },
  input: { target: string; route: NoahEsApiRoute },
): void {
  const deprecated = safeHeader(response.headers.get('Noah-Deprecated'))
  const sunset = safeHeader(response.headers.get('Noah-Sunset-Date'))
  if (deprecated == null && sunset == null) return
  const target = input.target === 'qa' || input.target === 'us' ? input.target : 'rejected'
  const key = `${target}\n${input.route}\n${deprecated ?? ''}\n${sunset ?? ''}`
  if (seen.has(key)) return
  if (seen.size >= MAX_KEYS) {
    const oldest = seen.keys().next().value
    if (oldest != null) seen.delete(oldest)
  }
  seen.set(key, true)
  console.error(
    `[noah-es] api deprecated target=${target} route=${input.route} httpStatus=${response.status} deprecated=${deprecated ?? ''} sunset=${sunset ?? ''}`,
  )
}
