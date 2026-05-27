export type SunoRequestContext = {
  /** Origin + path (query string omitted; see `params`). */
  url: string
  params: Record<string, string>
}

export function sunoRequestContextFromUrl(requestUrl: string): SunoRequestContext {
  const u = new URL(requestUrl)
  return {
    url: `${u.origin}${u.pathname}`,
    params: Object.fromEntries(u.searchParams.entries()),
  }
}
