import { describe, expect, it } from 'vitest'
import { NOAH_ES_CAPTURE_STRING_CAP_BYTES, NOAH_ES_PARSE_CAP_BYTES } from '../noahEsLimits'

describe('NOAH ES cap relationship', () => {
  it('keeps the capture string cap at least the base64 size of the parse cap', () => {
    expect(NOAH_ES_CAPTURE_STRING_CAP_BYTES).toBeGreaterThanOrEqual(
      Math.ceil(NOAH_ES_PARSE_CAP_BYTES / 3) * 4,
    )
  })
})
