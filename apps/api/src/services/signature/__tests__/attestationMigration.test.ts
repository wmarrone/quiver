import { describe, expect, it } from 'vitest'
import type { QueryRunner } from 'typeorm'
import { CONSENT_PURGE_DB_USER } from '../../consent/consentPurgeUser'
import { QuestionnaireAttestation1745645100135 } from '../../../migrations/1745645100135-QuestionnaireAttestation'
import { deviceClass, verificationSnapshot } from '../attestationService'

describe('attestation migration', () => {
  it('names the purge user in the delete trigger', async () => {
    const queries: string[] = []
    const runner = {
      query: async (sql: string) => {
        queries.push(sql)
      },
    }
    await new QuestionnaireAttestation1745645100135().up(runner as unknown as QueryRunner)
    expect(
      queries.some((sql) => sql.includes('BEFORE DELETE') && sql.includes(CONSENT_PURGE_DB_USER)),
    ).toBe(true)
  })
})

describe('attestation migration down', () => {
  it('drops the triggers before the tables when both tables are empty', async () => {
    const queries: string[] = []
    const runner = {
      query: async (sql: string) => {
        queries.push(sql)
        if (sql.includes('COUNT(*)')) return [{ n: 0 }]
        return []
      },
    }
    await new QuestionnaireAttestation1745645100135().down(runner as unknown as QueryRunner)
    const trigger = queries.findIndex((sql) => sql.includes('DROP TRIGGER'))
    const table = queries.findIndex((sql) => sql.includes('DROP TABLE'))
    expect(trigger).toBeGreaterThanOrEqual(0)
    expect(trigger).toBeLessThan(table)
    expect(queries.some((sql) => sql.includes(CONSENT_PURGE_DB_USER))).toBe(false)
  })

  it('refuses to drop anything when a counted row exists', async () => {
    const queries: string[] = []
    const runner = {
      query: async (sql: string) => {
        queries.push(sql)
        if (sql.includes('COUNT(*)')) return [{ n: 1 }]
        return []
      },
    }
    await expect(
      new QuestionnaireAttestation1745645100135().down(runner as unknown as QueryRunner),
    ).rejects.toThrow(/evidence/)
    expect(queries.some((sql) => sql.includes('DROP'))).toBe(false)
  })
})

describe('signature device and verification', () => {
  it('classifies a coarse browser family and records only a completed method', () => {
    expect(deviceClass('Mozilla/5.0 Edg/120.0', true)).toBe('kiosk/edge')
    expect(deviceClass('Chrome/120.0', false)).toBe('remote/chrome')
    expect(deviceClass('Firefox/120.0', false)).toBe('remote/firefox')
    expect(deviceClass('Safari/17.0', false)).toBe('remote/safari')
    expect(deviceClass('Other', false)).toBe('remote/other')
    expect(
      verificationSnapshot({
        policy: 'email_otp',
        verifiedAt: null,
        kiosk: false,
        isTest: false,
        verified: false,
      }),
    ).toEqual({ method: 'unverified', verifiedAt: null })
    const when = new Date('2026-03-12T18:00:00.000Z')
    expect(
      verificationSnapshot({
        policy: 'knowledge',
        verifiedAt: when,
        kiosk: false,
        isTest: false,
        verified: true,
      }),
    ).toEqual({ method: 'knowledge', verifiedAt: when })
    expect(
      verificationSnapshot({
        policy: 'email_otp',
        verifiedAt: when,
        kiosk: true,
        isTest: false,
        verified: true,
      }).method,
    ).toBe('kiosk')
  })
})
