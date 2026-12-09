import { describe, expect, it } from 'vitest'
import { parseEnvFile } from '../runCoverage.js'

describe('parseEnvFile', () => {
  it('reads assignment lines and skips comments', () => {
    const parsed = parseEnvFile(
      '# secret\nDB_NAME=quiver_test\nDB_PASSWORD="quoted"\n\nQUIVER_INTEGRATION_DB=1\n',
    )
    expect(parsed.DB_NAME).toBe('quiver_test')
    expect(parsed.DB_PASSWORD).toBe('quoted')
    expect(parsed.QUIVER_INTEGRATION_DB).toBe('1')
    expect(parsed['# secret']).toBeUndefined()
  })
})
