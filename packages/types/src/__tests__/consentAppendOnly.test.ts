import { describe, expect, it } from 'vitest'
import {
  CONSENT_APPEND_ONLY_TABLES,
  CONSENT_PURGE_DB_USER,
  consentDeleteTriggerSql,
  consentUpdateTriggerSql,
} from '../consentAppendOnly.js'

describe('consent append-only triggers', () => {
  it('builds the update trigger with no account exception', () => {
    const sql = consentUpdateTriggerSql('consent_decision')
    expect(sql).toBe(
      "CREATE TRIGGER `consent_decision_bu` BEFORE UPDATE ON `consent_decision` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consent_decision is append-only'",
    )
    expect(sql).not.toContain('SESSION_USER')
    expect(sql).not.toContain('SET @')
  })

  it('builds the delete trigger from the purge account constant', () => {
    const sql = consentDeleteTriggerSql('consent_withdrawal')
    expect(sql).toContain(`<> '${CONSENT_PURGE_DB_USER}'`)
    expect(sql).toContain("SUBSTRING_INDEX(SESSION_USER(), '@', 1)")
    expect(sql).not.toContain('SET @')
    expect(CONSENT_APPEND_ONLY_TABLES).toHaveLength(5)
  })

  it('refuses a table outside the five', () => {
    expect(() => consentUpdateTriggerSql('consent_document')).toThrow(/consent trigger table/)
    expect(() => consentDeleteTriggerSql('user')).toThrow(/consent trigger table/)
  })
})
