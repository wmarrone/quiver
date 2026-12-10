import { describe, expect, it } from 'vitest'
import { INTAKE_CONCEPT_BY_KEY, RED_FLAG_CONCEPTS } from '../concepts.js'
import { evaluateIntakeRedFlags, RED_FLAG_STORED_CODE_RULES } from '../redFlags.js'
import type { IntakeVerificationState } from '../snapshotDto.js'

function allVerified(): Record<string, IntakeVerificationState> {
  const map: Record<string, IntakeVerificationState> = {}
  for (const key of RED_FLAG_CONCEPTS) {
    map[key] = 'verified'
  }
  return map
}

function allClearAnswers(): Record<string, unknown> {
  return {
    hearing_asymmetry: 'no',
    hearing_onset_pattern: 'gradual',
    ear_infections: 'no',
    ear_surgery: false,
    ear_trauma_shape: 'no',
    dizziness_imbalance_falls: 'no',
  }
}

describe('QVR-222 AC 4 & AC 21: evaluateIntakeRedFlags', () => {
  it('covers every concept in RED_FLAG_CONCEPTS with pinned stored codes', () => {
    expect(RED_FLAG_CONCEPTS).toEqual([
      'hearing_asymmetry',
      'hearing_onset_pattern',
      'ear_infections',
      'ear_surgery',
      'ear_trauma_shape',
      'dizziness_imbalance_falls',
    ])
    expect(Object.keys(RED_FLAG_STORED_CODE_RULES).sort()).toEqual([...RED_FLAG_CONCEPTS].sort())
  })

  it('returns allVerifiedAndClear=true ONLY when all six are verified, answered, and clear', () => {
    const result = evaluateIntakeRedFlags(allClearAnswers(), allVerified())
    expect(result.allVerifiedAndClear).toBe(true)
    expect(result.flaggedItems).toEqual([])
    expect(result.unansweredItems).toEqual([])
    expect(result.unsureItems).toEqual([])
    expect(result.unavailableItems).toEqual([])
    expect(result.items.every((item) => item.status === 'clear')).toBe(true)
  })

  it('flags yes and boolean true on all five Yes/No concepts and sudden on onset pattern', () => {
    const yesStringResult = evaluateIntakeRedFlags(
      {
        hearing_asymmetry: 'yes',
        hearing_onset_pattern: 'sudden',
        ear_infections: 'yes',
        ear_surgery: 'yes',
        ear_trauma_shape: 'yes',
        dizziness_imbalance_falls: 'yes',
        ear_surgery_details: 'Private free-text clinical note that must never appear in banner',
      },
      allVerified(),
    )
    expect(yesStringResult.allVerifiedAndClear).toBe(false)
    expect(yesStringResult.flaggedItems.map((i) => i.conceptKey)).toEqual([...RED_FLAG_CONCEPTS])
    for (const item of yesStringResult.flaggedItems) {
      expect(item.label).toBe(INTAKE_CONCEPT_BY_KEY.get(item.conceptKey)?.label)
      expect(item.label).not.toContain('Private free-text')
    }

    const booleanTrueResult = evaluateIntakeRedFlags(
      {
        hearing_asymmetry: true,
        hearing_onset_pattern: 'sudden',
        ear_infections: true,
        ear_surgery: true,
        ear_trauma_shape: true,
        dizziness_imbalance_falls: true,
      },
      allVerified(),
    )
    expect(booleanTrueResult.allVerifiedAndClear).toBe(false)
    expect(booleanTrueResult.flaggedItems).toHaveLength(6)
  })

  it('marks onset pattern "unsure" as unsure and never clear', () => {
    const result = evaluateIntakeRedFlags(
      { ...allClearAnswers(), hearing_onset_pattern: 'unsure' },
      allVerified(),
    )
    expect(result.allVerifiedAndClear).toBe(false)
    expect(result.flaggedItems).toEqual([])
    expect(result.unsureItems.map((i) => i.conceptKey)).toEqual(['hearing_onset_pattern'])
  })

  it('marks missing, null, or blank answers as unanswered and never clear', () => {
    const answers = allClearAnswers()
    delete answers.ear_infections
    answers.ear_trauma_shape = '   '
    answers.dizziness_imbalance_falls = null

    const result = evaluateIntakeRedFlags(answers, allVerified())
    expect(result.allVerifiedAndClear).toBe(false)
    expect(result.unansweredItems.map((i) => i.conceptKey)).toEqual([
      'ear_infections',
      'ear_trauma_shape',
      'dizziness_imbalance_falls',
    ])
  })

  it('fails closed to not_available when conceptVerification is unverified or absent (pre-FLO45P-6)', () => {
    const partialVerification = allVerified()
    partialVerification.ear_surgery = 'unverified'
    delete partialVerification.hearing_asymmetry

    const partial = evaluateIntakeRedFlags(allClearAnswers(), partialVerification)
    expect(partial.allVerifiedAndClear).toBe(false)
    expect(partial.unavailableItems.map((i) => i.conceptKey)).toEqual([
      'hearing_asymmetry',
      'ear_surgery',
    ])
    expect(partial.items.find((i) => i.conceptKey === 'hearing_asymmetry')?.status).toBe(
      'not_available',
    )

    // Pre-gate FLO45P-6: all six unverified -> every item not_available, never allVerifiedAndClear.
    const preGate = evaluateIntakeRedFlags(allClearAnswers(), {})
    expect(preGate.allVerifiedAndClear).toBe(false)
    expect(preGate.items).toHaveLength(6)
    expect(preGate.items.every((i) => i.status === 'not_available')).toBe(true)
    expect(preGate.unavailableItems).toHaveLength(6)
  })

  it('treats unrecognized stored codes as unknown (in unavailableItems) and never clear (Flo E)', () => {
    const result = evaluateIntakeRedFlags(
      {
        ...allClearAnswers(),
        hearing_onset_pattern: 'intermittent_unexpected_code',
        ear_infections: 'maybe',
      },
      allVerified(),
    )
    expect(result.allVerifiedAndClear).toBe(false)
    expect(result.items.find((i) => i.conceptKey === 'hearing_onset_pattern')?.status).toBe(
      'unknown',
    )
    expect(result.items.find((i) => i.conceptKey === 'ear_infections')?.status).toBe('unknown')
    expect(result.unavailableItems.map((i) => i.conceptKey)).toEqual([
      'hearing_onset_pattern',
      'ear_infections',
    ])
  })
})
