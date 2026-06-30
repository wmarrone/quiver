import { describe, expect, it } from 'vitest'
import { CLINIC_PERSONA_QUESTIONNAIRE } from '@quiver/types'
import { computeScores } from '../../index.js'
import {
  buildIdealAnswersForPersona,
  clinicPersonaScorer,
  computeAxisScores,
  rankPersonas,
  type PersonaKey,
} from '../clinicPersonaScorer.js'

const ALL_PERSONAS: PersonaKey[] = [
  'benefit_closer',
  'generalist',
  'premium_seller',
  'tripp',
  'purist',
  'confident_educator',
]

describe('clinicPersonaScorer', () => {
  it.each(ALL_PERSONAS)('persona %s self-identifies as top match from ideal profile', (key) => {
    const answers = buildIdealAnswersForPersona(key)
    const score = clinicPersonaScorer(CLINIC_PERSONA_QUESTIONNAIRE, answers)
    expect(score.band).toBe(key)
    expect(score.name).toBe('clinic_persona')
    expect(score.value).toBeGreaterThan(0)
  })

  it('survivalist wins when operating model is very low (distinctive signal)', () => {
    const answers: Record<string, string> = {}
    for (let i = 1; i <= 32; i++) {
      answers[`q${i}`] = '3'
    }
    for (const qid of ['q13', 'q14', 'q15', 'q16', 'q31']) {
      answers[qid] = qid === 'q14' || qid === 'q16' || qid === 'q31' ? '5' : '1'
    }
    const score = clinicPersonaScorer(CLINIC_PERSONA_QUESTIONNAIRE, answers)
    expect(score.band).toBe('survivalist')
  })

  it('excludes dk answers from axis averages', () => {
    const answers = buildIdealAnswersForPersona('tripp')
    answers['q1'] = 'dk'
    answers['q2'] = 'dk'
    answers['q3'] = 'dk'
    answers['q4'] = 'dk'
    answers['q24'] = 'dk'
    answers['q28'] = 'dk'
    const axisScores = computeAxisScores(answers)
    expect(axisScores.clinical).toBeNull()
    expect(axisScores.value).not.toBeNull()
  })

  it('reverse-coded items flip before averaging', () => {
    const answers: Record<string, string> = {}
    for (let i = 1; i <= 32; i++) {
      answers[`q${i}`] = '1'
    }
    answers['q2'] = '5'
    const axisScores = computeAxisScores(answers)
    expect(axisScores.clinical).toBeCloseTo((1 + 1 + 1 + 1 + 1 + 1) / 6, 5)
  })

  it('neutral-all profile maps to generalist as top match', () => {
    const answers: Record<string, string> = {}
    for (let i = 1; i <= 32; i++) {
      answers[`q${i}`] = '3'
    }
    const ranked = rankPersonas(computeAxisScores(answers))
    expect(ranked[0]?.personaKey).toBe('generalist')
  })

  it('computeScores end-to-end via registered module', () => {
    const answers = buildIdealAnswersForPersona('premium_seller')
    const { scores, provenance } = computeScores(CLINIC_PERSONA_QUESTIONNAIRE, answers)
    expect(scores).toHaveLength(1)
    expect(scores[0]?.name).toBe('clinic_persona')
    expect(scores[0]?.band).toBe('premium_seller')
    expect(scores[0]?.subscales?.axis_value).toBeDefined()
    expect(scores[0]?.subscales?.persona_premium_seller).toBeDefined()
    expect(provenance[0]).toEqual({
      kind: 'module',
      moduleName: 'clinic_persona',
      moduleVersion: '1',
    })
  })
})
