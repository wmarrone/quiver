import { describe, expect, it } from 'vitest'
import {
  IWMS_LIST_CHAR_CAP,
  IWMS_LIST_ROW_CAP,
  IWMS_LIST_TRUNCATION_HINT,
  capIwmsList,
  capIwmsSingle,
} from '../iwmsListCap'
import { serializedToolResultLength, toolResult } from '../mcpToolResult'

describe('capIwmsList', () => {
  it('returns the route array unchanged when it fits', () => {
    const rows = [{ slug: 'a' }, { slug: 'b' }]
    expect(capIwmsList(rows)).toEqual({ body: rows, truncated: false, hint: null })
  })

  it('cuts to the row cap and uses the static hint', () => {
    const rows = Array.from({ length: IWMS_LIST_ROW_CAP + 5 }, (_, index) => ({ id: index }))
    const capped = capIwmsList(rows)
    expect(capped.truncated).toBe(true)
    expect(capped.hint).toBe(IWMS_LIST_TRUNCATION_HINT)
    expect(Array.isArray(capped.body)).toBe(true)
    expect((capped.body as unknown[]).length).toBe(IWMS_LIST_ROW_CAP)
    expect(capped.hint).not.toContain('practice')
    expect(serializedToolResultLength(capped)).toBeLessThanOrEqual(IWMS_LIST_CHAR_CAP)
  })

  it('cuts a wide row until the serialized response fits', () => {
    const rows = [{ notes: 'x'.repeat(80_000) }, { notes: 'y'.repeat(80_000) }]
    const capped = capIwmsList(rows)
    expect(capped.truncated).toBe(true)
    expect(capped.hint).toBe(IWMS_LIST_TRUNCATION_HINT)
    expect(serializedToolResultLength(capped)).toBeLessThanOrEqual(IWMS_LIST_CHAR_CAP)
    expect(JSON.stringify(toolResult(1, capped, false)).length).toBeLessThanOrEqual(
      IWMS_LIST_CHAR_CAP,
    )
  })

  it('does not slice a non-array body', () => {
    const huge = { notes: 'z'.repeat(IWMS_LIST_CHAR_CAP) }
    const capped = capIwmsSingle(huge)
    expect(capped).toEqual({
      body: null,
      truncated: true,
      hint: IWMS_LIST_TRUNCATION_HINT,
    })
    expect(capIwmsList(huge)).toEqual(capped)
  })
})
