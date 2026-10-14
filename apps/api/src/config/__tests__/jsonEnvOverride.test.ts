import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  JSON_ENV_OVERRIDE_MAX_LENGTH,
  readBullseyeDefaultChartOverride,
  readJsonEnvOverride,
  resetJsonEnvOverrideForTests,
} from '../env'

const schema = z.object({ rings: z.number().int() }).strict()

describe('readJsonEnvOverride', () => {
  afterEach(() => {
    delete process.env.EXAMPLE_JSON
    delete process.env.BULLSEYE_DEFAULT_CHART
    resetJsonEnvOverrideForTests()
    vi.restoreAllMocks()
  })

  it('treats unset and empty as unset without warning', () => {
    const warn = vi.spyOn(console, 'warn')
    expect(readJsonEnvOverride('EXAMPLE_JSON', schema)).toEqual({ kind: 'unset' })
    process.env.EXAMPLE_JSON = ''
    expect(readJsonEnvOverride('EXAMPLE_JSON', schema)).toEqual({ kind: 'unset' })
    expect(warn).not.toHaveBeenCalled()
  })

  it('returns a typed value and memoizes the raw string', () => {
    process.env.EXAMPLE_JSON = '{"rings":4}'
    const first = readJsonEnvOverride('EXAMPLE_JSON', schema)
    expect(first).toEqual({ kind: 'ok', value: { rings: 4 } })
    process.env.EXAMPLE_JSON = '{"rings":9}'
    expect(readJsonEnvOverride('EXAMPLE_JSON', schema)).toEqual({ kind: 'ok', value: { rings: 9 } })
  })

  it('rejects over-long, unparseable, and schema-invalid values', () => {
    process.env.EXAMPLE_JSON = 'x'.repeat(JSON_ENV_OVERRIDE_MAX_LENGTH + 1)
    expect(readJsonEnvOverride('EXAMPLE_JSON', schema)).toEqual({
      kind: 'rejected',
      reason: 'too_long',
    })
    resetJsonEnvOverrideForTests()
    process.env.EXAMPLE_JSON = '{not json'
    expect(readJsonEnvOverride('EXAMPLE_JSON', schema)).toEqual({
      kind: 'rejected',
      reason: 'parse',
    })
    resetJsonEnvOverrideForTests()
    process.env.EXAMPLE_JSON = '{"rings":1,"extra":true}'
    expect(readJsonEnvOverride('EXAMPLE_JSON', schema)).toEqual({
      kind: 'rejected',
      reason: 'schema',
    })
  })

  it('reads the bullseye chart override through the shared schema', () => {
    expect(readBullseyeDefaultChartOverride()).toEqual({ kind: 'unset' })
    process.env.BULLSEYE_DEFAULT_CHART = '{"rings":2,"breakpoints":[4,9]}'
    expect(readBullseyeDefaultChartOverride()).toEqual({
      kind: 'ok',
      value: { rings: 2, breakpoints: [4, 9] },
    })
  })
})
