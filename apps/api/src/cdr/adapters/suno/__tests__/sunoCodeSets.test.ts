import { describe, expect, it } from 'vitest'
import {
  CONTACT_RELATIONSHIP_BY_KEY,
  PAYER_TYPE_BY_KEY,
  POLICY_RANK_BY_KEY,
  POLICY_TYPE_BY_KEY,
  POLICYHOLDER_RELATIONSHIP_BY_KEY,
} from '@quiver/types'
import {
  SUNO_APPOINTMENT_STATUSES,
  SUNO_CONTACT_RELATIONSHIPS,
  SUNO_PAYER_TYPES,
  SUNO_POLICY_RANKS,
  SUNO_POLICY_TYPES,
  SUNO_POLICYHOLDER_RELATIONSHIPS,
  sunoAppointmentStatusToVisitStatusKey,
  sunoContactRelationshipToQuiverCode,
  sunoPayerTypeToQuiverCode,
  sunoPolicyRankToQuiverCode,
  sunoPolicyTypeToQuiverCode,
  sunoPolicyholderRelationshipToQuiverCode,
} from '../sunoCodeSets'

describe('sunoPayerTypeToQuiverCode', () => {
  it.each(SUNO_PAYER_TYPES)('Suno $sunoCode ($label) → $quiverKey', ({ sunoCode, quiverKey }) => {
    expect(sunoPayerTypeToQuiverCode(sunoCode)).toBe(PAYER_TYPE_BY_KEY.get(quiverKey)!.code)
  })

  it('returns null for unknown Suno codes', () => {
    expect(sunoPayerTypeToQuiverCode(55)).toBeNull()
    expect(sunoPayerTypeToQuiverCode(null)).toBeNull()
    expect(sunoPayerTypeToQuiverCode('1')).toBeNull()
  })
})

describe('sunoPolicyTypeToQuiverCode', () => {
  it.each(SUNO_POLICY_TYPES)('Suno $sunoCode ($label) → $quiverKey', ({ sunoCode, quiverKey }) => {
    expect(sunoPolicyTypeToQuiverCode(sunoCode)).toBe(POLICY_TYPE_BY_KEY.get(quiverKey)!.code)
  })

  it('returns null for unknown Suno codes', () => {
    expect(sunoPolicyTypeToQuiverCode(99)).toBeNull()
  })
})

describe('sunoPolicyRankToQuiverCode', () => {
  it.each(SUNO_POLICY_RANKS)('Suno $sunoCode ($label) → $quiverKey', ({ sunoCode, quiverKey }) => {
    expect(sunoPolicyRankToQuiverCode(sunoCode)).toBe(POLICY_RANK_BY_KEY.get(quiverKey)!.code)
  })

  it('returns null for unknown Suno codes', () => {
    expect(sunoPolicyRankToQuiverCode(50)).toBeNull()
  })
})

describe('sunoPolicyholderRelationshipToQuiverCode', () => {
  it.each(SUNO_POLICYHOLDER_RELATIONSHIPS)(
    'Suno $sunoCode ($label) → $quiverKey',
    ({ sunoCode, quiverKey }) => {
      expect(sunoPolicyholderRelationshipToQuiverCode(sunoCode)).toBe(
        POLICYHOLDER_RELATIONSHIP_BY_KEY.get(quiverKey)!.code,
      )
    },
  )

  it('returns null for unknown Suno codes', () => {
    expect(sunoPolicyholderRelationshipToQuiverCode(88)).toBeNull()
  })
})

describe('sunoContactRelationshipToQuiverCode', () => {
  it.each(SUNO_CONTACT_RELATIONSHIPS)(
    'Suno $sunoCode ($label) → $quiverKey',
    ({ sunoCode, quiverKey }) => {
      expect(sunoContactRelationshipToQuiverCode(sunoCode)).toBe(
        CONTACT_RELATIONSHIP_BY_KEY.get(quiverKey)!.code,
      )
    },
  )

  it('returns null for unknown Suno codes', () => {
    expect(sunoContactRelationshipToQuiverCode(50)).toBeNull()
  })
})

describe('sunoAppointmentStatusToVisitStatusKey', () => {
  it.each(SUNO_APPOINTMENT_STATUSES)(
    'Suno $sunoCode ($label) → $quiverKey',
    ({ sunoCode, quiverKey }) => {
      expect(sunoAppointmentStatusToVisitStatusKey(sunoCode)).toBe(quiverKey)
    },
  )

  it('returns null for unknown Suno codes', () => {
    expect(sunoAppointmentStatusToVisitStatusKey(100)).toBeNull()
    expect(sunoAppointmentStatusToVisitStatusKey(null)).toBeNull()
  })
})
