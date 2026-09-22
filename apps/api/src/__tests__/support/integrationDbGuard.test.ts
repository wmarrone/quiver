import { afterEach, describe, expect, it } from 'vitest'
import { assertIntegrationEnabledInCi } from './integrationDbGuard'

describe('assertIntegrationEnabledInCi', () => {
  const previousCi = process.env.CI
  const previousFlag = process.env.QUIVER_INTEGRATION_DB

  afterEach(() => {
    restore('CI', previousCi)
    restore('QUIVER_INTEGRATION_DB', previousFlag)
  })

  it('throws when CI is true and the integration flag is missing', () => {
    process.env.CI = 'true'
    delete process.env.QUIVER_INTEGRATION_DB
    expect(() => assertIntegrationEnabledInCi()).toThrow(/QUIVER_INTEGRATION_DB is not 1/)
  })

  it('throws when CI is 1 and the integration flag is missing', () => {
    process.env.CI = '1'
    delete process.env.QUIVER_INTEGRATION_DB
    expect(() => assertIntegrationEnabledInCi()).toThrow(/QUIVER_INTEGRATION_DB is not 1/)
  })

  it('does not throw when CI is set and QUIVER_INTEGRATION_DB is 1', () => {
    process.env.CI = 'true'
    process.env.QUIVER_INTEGRATION_DB = '1'
    expect(() => assertIntegrationEnabledInCi()).not.toThrow()
  })

  it('does not throw when CI is unset', () => {
    delete process.env.CI
    delete process.env.QUIVER_INTEGRATION_DB
    expect(() => assertIntegrationEnabledInCi()).not.toThrow()
  })
})

function restore(name: 'CI' | 'QUIVER_INTEGRATION_DB', value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name]
  } else {
    process.env[name] = value
  }
}
