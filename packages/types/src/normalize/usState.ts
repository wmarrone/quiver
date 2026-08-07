import { US_STATE_BY_CODE, US_STATE_BY_NAME, type UsStateCode } from '../usStates.js'
import { emptyToNull, failResult, okResult, type NormalizeResult } from './types.js'

/**
 * Accepts `OH`, `oh`, `Ohio`, `ohio` and emits the 2-letter code.
 */
export function normalizeUsState(raw: string | null | undefined): NormalizeResult<UsStateCode> {
  const empty = emptyToNull(raw)
  if (empty == null) {
    return { ok: true, value: null, changed: raw != null && String(raw).trim().length === 0 }
  }
  const upper = empty.toUpperCase()
  const byCode = US_STATE_BY_CODE.get(upper)
  if (byCode != null) {
    return okResult(byCode.code as UsStateCode, byCode.code !== empty)
  }
  const byName = US_STATE_BY_NAME.get(empty.toLowerCase())
  if (byName != null) {
    return okResult(byName.code as UsStateCode, true)
  }
  return failResult('state is not a valid US state or territory')
}
