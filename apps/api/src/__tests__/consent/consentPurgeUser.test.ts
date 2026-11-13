import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CONSENT_PURGE_DB_USER,
  consentDeployAccountBlockReason,
  consentPurgeTestAllowed,
} from '../../services/consent/consentPurgeUser.js'

describe('consentDeployAccountBlockReason', () => {
  it('allows a database with neither the purge user nor an anonymous account', () => {
    expect(consentDeployAccountBlockReason(['root', 'quiver'])).toBeNull()
  })

  it('runs the purge-user test only against CI or local MySQL', () => {
    expect(consentPurgeTestAllowed('127.0.0.1')).toBe(true)
    expect(consentPurgeTestAllowed('localhost')).toBe(true)
    expect(consentPurgeTestAllowed(undefined)).toBe(false)
    expect(consentPurgeTestAllowed('prod.cluster.example')).toBe(false)
  })

  it('blocks the purge user and an anonymous account', () => {
    expect(consentDeployAccountBlockReason([CONSENT_PURGE_DB_USER])).toMatch(/security event/)
    expect(consentDeployAccountBlockReason([''])).toMatch(/anonymous/)
  })

  it('checks the purge account before the migrate task applies migrations', () => {
    const source = readFileSync(join(__dirname, '../../db/migrate.ts'), 'utf8')
    const guard = source.indexOf('await assertConsentAccountsAbsent()')
    const run = source.indexOf('runMigrations')
    expect(guard).toBeGreaterThan(-1)
    expect(run).toBeGreaterThan(guard)
  })
})
