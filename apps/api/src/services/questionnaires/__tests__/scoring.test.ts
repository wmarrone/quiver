import { describe, expect, it } from 'vitest'
import { TEST_ALL_TYPES_QUESTIONNAIRE } from '@quiver/types'
import { computeDeclarativeScore, computeScores, validateResponseForSubmit } from '../scoring.js'

describe('validateResponseForSubmit', () => {
  const validAnswers = {
    preferred_contact: 'email',
    interests: ['hearing'],
    years_experience: 5,
    satisfaction: 4,
    start_date: '2024-06-01',
    newsletter: true,
  }

  it('accepts valid answers against all-types fixture', () => {
    const r = validateResponseForSubmit(TEST_ALL_TYPES_QUESTIONNAIRE, validAnswers)
    expect(r.ok).toBe(true)
  })

  it('rejects invalid schema blob', () => {
    const r = validateResponseForSubmit({ not: 'a schema' }, validAnswers)
    expect(r.ok).toBe(false)
  })

  it('accepts legacy stub schema without validation', () => {
    const r = validateResponseForSubmit({ version: 1, fields: [] }, { q1: 'x' })
    expect(r.ok).toBe(true)
  })
})

describe('computeScores', () => {
  const answers = {
    preferred_contact: 'email',
    interests: ['hearing'],
    years_experience: 10,
    satisfaction: 5,
    start_date: '2024-06-01',
    newsletter: true,
  }

  it('computes engagement_score from declarative config', () => {
    const { scores, provenance } = computeScores(TEST_ALL_TYPES_QUESTIONNAIRE, answers)
    expect(scores).toHaveLength(1)
    expect(scores[0]?.name).toBe('engagement_score')
    expect(scores[0]?.value).toBeGreaterThan(0)
    expect(provenance[0]?.kind).toBe('declarative')
  })

  it('assigns band label from cutoffs', () => {
    const { scores } = computeScores(TEST_ALL_TYPES_QUESTIONNAIRE, answers)
    expect(scores[0]?.band).toBeDefined()
  })
})

describe('computeDeclarativeScore', () => {
  it('uses optionWeights for boolean terms', () => {
    const def = TEST_ALL_TYPES_QUESTIONNAIRE.scoring![0]!
    if (def.kind !== 'declarative') throw new Error('expected declarative')
    const { score } = computeDeclarativeScore(def, TEST_ALL_TYPES_QUESTIONNAIRE, {
      satisfaction: 3,
      years_experience: 0,
      newsletter: true,
    })
    expect(score.value).toBeGreaterThan(0)
  })

  it('sums multi-select option weights including negatives', () => {
    const schema = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      scoring: [
        {
          kind: 'declarative' as const,
          name: 'interest_score',
          terms: [
            {
              questionId: 'interests',
              optionWeights: { hearing: 3, balance: -1, tinnitus: 2, accessories: 0 },
            },
          ],
        },
      ],
    }
    const { scores } = computeScores(schema, {
      interests: ['hearing', 'balance', 'tinnitus'],
    })
    expect(scores[0]?.value).toBe(4)
  })

  it('prunes stale hidden answers before scoring via validateResponseForSubmit', () => {
    const r = validateResponseForSubmit(TEST_ALL_TYPES_QUESTIONNAIRE, {
      preferred_contact: 'email',
      interests: ['hearing'],
      years_experience: 5,
      satisfaction: 4,
      start_date: '2024-06-01',
      newsletter: true,
      phone_number: '555-0100',
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.answers.phone_number).toBeUndefined()
      const { scores } = computeScores(r.schema, r.answers)
      expect(scores[0]?.value).toBeGreaterThan(0)
    }
  })
})
