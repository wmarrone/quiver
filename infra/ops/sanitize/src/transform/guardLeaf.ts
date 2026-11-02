import { redactErrorLine } from './guardErrorLine.js'
import { guardErrorsSummary } from './guardErrorsSummary.js'
import { guardOptionWeights, guardSubscales } from './guardNumberMap.js'
import { guardOpenMap } from './guardOpenMap.js'
import { guardPlainPathSegments } from './guardPaths.js'
import { guardVcpMonthly } from './guardVcpMonthly.js'

function asText(value: unknown): string | null {
  if (value == null) return null
  if (typeof value === 'string') return value
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value)
}

function parsed(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}

/** Apply one map guard. `allowedKeys === null` is the unresolved-definition fail-safe for subscales. */
export function guardLeaf(
  guard: string,
  value: unknown,
  allowedKeys: readonly string[] | null,
): unknown {
  if (guard === 'redact_error_line_200') return redactErrorLine(asText(value))
  if (guard === 'plain_path_segments') return guardPlainPathSegments(value)
  if (guard === 'errors_summary_counts') return guardErrorsSummary(parsed(value))
  if (guard === 'open_map_scalars_or_short_codes') return guardOpenMap(parsed(value))
  if (guard === 'vcp_monthly_override_map') return guardVcpMonthly(parsed(value))
  if (guard === 'option_weights_number_map') return guardOptionWeights(parsed(value))
  if (guard === 'subscales_number_map') return guardSubscales(parsed(value), allowedKeys)
  throw new Error(`unknown guard ${guard}`)
}
