import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { assertIntegrationEnv } from './integrationGuard.js'

describe('integration guard (QVR-121 C5)', () => {
  it('allows loopback hosts, throwaway databases and unset values', () => {
    expect(() => assertIntegrationEnv({})).not.toThrow()
    expect(() => assertIntegrationEnv({ DB_HOST: '' })).not.toThrow()
    expect(() =>
      assertIntegrationEnv({ DB_HOST: '127.0.0.1', DB_NAME: 'quiver_sanitize' }),
    ).not.toThrow()
    expect(() =>
      assertIntegrationEnv({ DB_HOST: 'localhost', DB_NAME: 'quiver_restore' }),
    ).not.toThrow()
  })

  it('refuses a named host', () => {
    for (const host of ['db.internal.example', '10.1.2.3', '/tmp/mysql.sock']) {
      expect(() => assertIntegrationEnv({ DB_HOST: host })).toThrow(/non-local DB_HOST/)
    }
  })

  it('refuses the application database names', () => {
    for (const name of ['quiver', 'quiver_dev']) {
      expect(() => assertIntegrationEnv({ DB_NAME: name })).toThrow(/DB_NAME/)
      expect(() => assertIntegrationEnv({ SANITIZE_DATABASE: name })).toThrow(/SANITIZE_DATABASE/)
    }
  })

  it('is registered as a setup file of the integration config', () => {
    const config = readFileSync(
      fileURLToPath(new URL('../vitest.integration.config.ts', import.meta.url)),
      'utf8',
    )
    expect(config).toContain("setupFiles: ['src/testSetup/localOnly.ts']")
  })
})
