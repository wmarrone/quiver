import { afterEach, describe, expect, it } from 'vitest'
import { setAuditContextModeForTests } from '../auditContext'

describe('setAuditContextModeForTests', () => {
  const previous = process.env.NODE_ENV

  afterEach(() => {
    process.env.NODE_ENV = previous
    setAuditContextModeForTests('present')
  })

  it('throws when a non-present mode is used outside test', () => {
    process.env.NODE_ENV = 'production'
    expect(() => setAuditContextModeForTests('missing')).toThrow(
      'Audit context test mode is only available when NODE_ENV is test.',
    )
    expect(() => setAuditContextModeForTests('throwing')).toThrow(
      'Audit context test mode is only available when NODE_ENV is test.',
    )
    expect(() => setAuditContextModeForTests('present')).not.toThrow()
  })
})
