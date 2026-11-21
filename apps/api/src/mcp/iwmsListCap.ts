import { serializedToolResultLength } from './mcpToolResult'

export const IWMS_LIST_ROW_CAP = 1_000
/** Characters of the serialized JSON-RPC response, not the route body alone. */
export const IWMS_LIST_CHAR_CAP = 140_000
export const IWMS_LIST_TRUNCATION_HINT = 'Narrow the list with a filter.'

export type IwmsToolBody = {
  body: unknown
  truncated: boolean
  hint: string | null
}

function payload(body: unknown, truncated: boolean): IwmsToolBody {
  return {
    body,
    truncated,
    hint: truncated ? IWMS_LIST_TRUNCATION_HINT : null,
  }
}

function fits(body: unknown, truncated: boolean): boolean {
  return serializedToolResultLength(payload(body, truncated)) <= IWMS_LIST_CHAR_CAP
}

/**
 * Tradeoff: docs/dev/engineering-standards.md accepted tradeoff register, IWMS assistant list cap.
 * A non-array body is not sliced. Only the org-profile list is expected to hit that path.
 */
export function capIwmsSingle(routeBody: unknown): IwmsToolBody {
  if (fits(routeBody, false)) return payload(routeBody, false)
  return payload(null, true)
}

export function capIwmsList(routeBody: unknown): IwmsToolBody {
  if (!Array.isArray(routeBody)) return capIwmsSingle(routeBody)
  if (routeBody.length <= IWMS_LIST_ROW_CAP && fits(routeBody, false)) {
    return payload(routeBody, false)
  }
  const maxRows = Math.min(routeBody.length, IWMS_LIST_ROW_CAP)
  let low = 0
  let high = maxRows
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (fits(routeBody.slice(0, mid), true)) low = mid
    else high = mid - 1
  }
  return payload(routeBody.slice(0, low), true)
}
