import { ApiError, isProblemJsonContentType, parseProblemBody } from './errors.js'
import type { ApiRequester } from './client.js'

export type BinaryDownload = {
  blob: Blob
  filename: string
}

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (header == null) return fallback
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(header)
  if (match?.[1] == null) return fallback
  try {
    return decodeURIComponent(match[1].replace(/"/g, '').trim())
  } catch {
    return match[1].replace(/"/g, '').trim() || fallback
  }
}

export async function fetchBinaryDownload(
  client: ApiRequester,
  path: string,
  fallbackFilename: string,
  xOrgContext?: string,
): Promise<BinaryDownload> {
  const { baseUrl, fetchImpl, defaultHeaders } = client.getHttpContext()
  const headers = new Headers(defaultHeaders)
  if (xOrgContext != null && xOrgContext.length > 0) {
    headers.set('X-Org-Context', xOrgContext)
  }
  const res = await fetchImpl(`${baseUrl}${path}`, {
    method: 'GET',
    credentials: 'include',
    headers,
  })
  if (!res.ok) {
    const ct = res.headers.get('content-type')
    const bodyText = await res.text().catch(() => '')
    if (isProblemJsonContentType(ct)) {
      try {
        const problem = parseProblemBody(JSON.parse(bodyText) as unknown)
        if (problem != null) {
          throw new ApiError(problem)
        }
      } catch (e) {
        if (e instanceof ApiError) throw e
      }
    }
    throw new ApiError({
      type: 'about:blank',
      title: res.statusText || 'Download failed',
      status: res.status,
      detail: bodyText.slice(0, 200) || `HTTP ${res.status}`,
    })
  }
  const blob = await res.blob()
  return {
    blob,
    filename: filenameFromDisposition(res.headers.get('content-disposition'), fallbackFilename),
  }
}
