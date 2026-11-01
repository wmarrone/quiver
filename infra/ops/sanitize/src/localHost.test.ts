import { describe, expect, it } from 'vitest'
import { assertLocalHost, isLocalHost } from './localHost.js'

describe('localHost (QVR-121 C3)', () => {
  it('accepts loopback names only', () => {
    for (const host of ['localhost', '127.0.0.1', '::1']) {
      expect(isLocalHost(host)).toBe(true)
      expect(() => assertLocalHost(host)).not.toThrow()
    }
  })

  it('refuses a leading-slash socket path and any named host', () => {
    for (const host of ['/tmp/mysql.sock', '/', 'db.internal.example', '10.0.0.5', '']) {
      expect(isLocalHost(host)).toBe(false)
      expect(() => assertLocalHost(host)).toThrow(/non-local host/)
    }
  })
})
