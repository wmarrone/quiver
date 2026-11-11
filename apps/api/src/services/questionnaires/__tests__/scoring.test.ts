import { describe, expect, it } from 'vitest'
import {
  CLINIC_PERSONA_QUESTIONNAIRE,
  DHI_QUESTIONNAIRE,
  MINI_COG_QUESTIONNAIRE,
  TEST_ALL_TYPES_QUESTIONNAIRE,
  THI_QUESTIONNAIRE,
  questionnaireSchema,
  validateQuestionnaireAnswers,
} from '@quiver/types'
import '../scorers/index.js'
import { computeDeclarativeScore, computeScores, validateResponseForSubmit } from '../scoring.js'

function thiAnswers(value: 'yes' | 'sometimes' | 'no'): Record<string, string> {
  return Object.fromEntries(THI_QUESTIONNAIRE.questions.map((q) => [q.id, value]))
}

function dhiAnswers(value: 'yes' | 'sometimes' | 'no'): Record<string, string> {
  return Object.fromEntries(DHI_QUESTIONNAIRE.questions.map((q) => [q.id, value]))
}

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
    const invalid = validateResponseForSubmit({ not: 'a schema' }, validAnswers)
    expect(invalid.ok).toBe(false)
    const legacy = validateResponseForSubmit({ version: 1, fields: [] }, { q1: 'x' })
    expect(legacy.ok).toBe(false)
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
              path: 'interests',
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

describe('launch drill-down questionnaires (THI, DHI, Mini-Cog)', () => {
  it('THI all-yes scores 100 with Catastrophic band', () => {
    const { scores } = computeScores(THI_QUESTIONNAIRE, thiAnswers('yes'))
    expect(scores[0]?.name).toBe('thi_total')
    expect(scores[0]?.value).toBe(100)
    expect(scores[0]?.band).toBe('Catastrophic')
  })

  it('THI all-no scores 0 with Slight band', () => {
    const { scores } = computeScores(THI_QUESTIONNAIRE, thiAnswers('no'))
    expect(scores[0]?.value).toBe(0)
    expect(scores[0]?.band).toBe('Slight')
  })

  it('DHI computes total and P/E/F subscales', () => {
    const { scores } = computeScores(DHI_QUESTIONNAIRE, dhiAnswers('yes'))
    const total = scores[0]
    expect(total?.name).toBe('dhi_total')
    expect(total?.value).toBe(100)
    expect(total?.subscales?.physical).toBe(28)
    expect(total?.subscales?.emotional).toBe(36)
    expect(total?.subscales?.functional).toBe(36)
  })

  it('thiAllSometimesScores50', () => {
    const { scores } = computeScores(THI_QUESTIONNAIRE, thiAnswers('sometimes'))
    expect(scores[0]?.value).toBe(50)
    expect(scores[0]?.band).toBe('Moderate')
  })

  it('dhiAllSometimesScores50WithSubscales', () => {
    const { scores } = computeScores(DHI_QUESTIONNAIRE, dhiAnswers('sometimes'))
    const total = scores[0]
    expect(total?.value).toBe(50)
    expect(total?.subscales?.physical).toBe(14)
    expect(total?.subscales?.emotional).toBe(18)
    expect(total?.subscales?.functional).toBe(18)
  })

  it('Mini-Cog positive screen when total <= 2', () => {
    const { scores } = computeScores(MINI_COG_QUESTIONNAIRE, {
      word_list_version: '1',
      recall_word_1: false,
      recall_word_2: false,
      recall_word_3: false,
      clock_draw: 'abnormal',
    })
    expect(scores[0]?.name).toBe('mini_cog_total')
    expect(scores[0]?.value).toBe(0)
    expect(scores[0]?.band).toBe('Positive screen')
  })

  it('Mini-Cog negative screen when total >= 3', () => {
    const { scores } = computeScores(MINI_COG_QUESTIONNAIRE, {
      word_list_version: '2',
      recall_word_1: true,
      recall_word_2: true,
      recall_word_3: true,
      clock_draw: 'abnormal',
    })
    expect(scores[0]?.value).toBe(3)
    expect(scores[0]?.band).toBe('Negative screen')
  })

  it('Mini-Cog max score is 5 with normal clock and full recall', () => {
    const { scores } = computeScores(MINI_COG_QUESTIONNAIRE, {
      word_list_version: '3',
      recall_word_1: true,
      recall_word_2: true,
      recall_word_3: true,
      clock_draw: 'normal',
    })
    expect(scores[0]?.value).toBe(5)
    expect(scores[0]?.band).toBe('Negative screen')
  })
})

describe('allTypesFixtureParsesAndNewsletterScoreIsUnchanged', () => {
  it('parses and scores satisfaction, experience, and newsletter to 20 High', () => {
    expect(questionnaireSchema.safeParse(TEST_ALL_TYPES_QUESTIONNAIRE).success).toBe(true)
    const { scores } = computeScores(TEST_ALL_TYPES_QUESTIONNAIRE, {
      years_experience: 10,
      satisfaction: 5,
      newsletter: true,
    })
    expect(scores).toEqual([
      {
        name: 'engagement_score',
        value: 20,
        band: 'High',
        subscales: undefined,
      },
    ])
  })
})

describe('test-all-types parses, validates, and scores', () => {
  it('parses, validates, and scores', () => {
    const parsed = questionnaireSchema.safeParse(TEST_ALL_TYPES_QUESTIONNAIRE)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data.questions.map((q) => q.type)).toEqual([
      'single_select',
      'multi_select',
      'free_text',
      'numeric',
      'scale',
      'date',
      'boolean',
      'free_text',
      'free_text',
    ])
    expect(parsed.data.scoring?.[0]?.kind).toBe('declarative')
    const answers = {
      preferred_contact: 'email',
      interests: ['hearing'],
      years_experience: 5,
      satisfaction: 4,
      start_date: '2024-06-01',
      newsletter: false,
    }
    const validated = validateQuestionnaireAnswers(parsed.data, answers)
    expect(validated.ok).toBe(true)
    const { scores } = computeScores(parsed.data, answers)
    expect(scores).toEqual([
      {
        name: 'engagement_score',
        value: 10.5,
        band: 'Medium',
        subscales: undefined,
      },
    ])
  })
})

describe('clinic persona parses, validates, and scores', () => {
  it('parses, validates, and scores', () => {
    const parsed = questionnaireSchema.safeParse(CLINIC_PERSONA_QUESTIONNAIRE)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data.questions).toHaveLength(32)
    expect(parsed.data.questions.map((q) => q.type)).toEqual(Array(32).fill('single_select'))
    expect(parsed.data.scoring?.[0]?.kind).toBe('module')
    const answers = Object.fromEntries(parsed.data.questions.map((q) => [q.id, '3']))
    const validated = validateQuestionnaireAnswers(parsed.data, answers)
    expect(validated.ok).toBe(true)
    const { scores } = computeScores(parsed.data, answers)
    expect(scores[0]?.name).toBe('clinic_persona')
    expect(scores[0]?.band).toBe('generalist')
    expect(scores[0]?.value).toBe(100)
    expect(Object.keys(scores[0] ?? {}).sort()).toEqual(['band', 'name', 'subscales', 'value'])
  })
})

describe('THI parses, validates, and scores', () => {
  it('parses, validates, and scores', () => {
    const parsed = questionnaireSchema.safeParse(THI_QUESTIONNAIRE)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data.questions).toHaveLength(25)
    expect(parsed.data.questions.map((q) => q.type)).toEqual(Array(25).fill('single_select'))
    expect(parsed.data.scoring?.[0]?.kind).toBe('declarative')
    const answers = Object.fromEntries(parsed.data.questions.map((q) => [q.id, 'sometimes']))
    const validated = validateQuestionnaireAnswers(parsed.data, answers)
    expect(validated.ok).toBe(true)
    const { scores } = computeScores(parsed.data, answers)
    expect(scores).toEqual([
      { name: 'thi_total', value: 50, band: 'Moderate', subscales: undefined },
    ])
  })
})

describe('DHI parses, validates, and scores', () => {
  it('parses, validates, and scores', () => {
    const parsed = questionnaireSchema.safeParse(DHI_QUESTIONNAIRE)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data.questions).toHaveLength(25)
    expect(parsed.data.questions.map((q) => q.type)).toEqual(Array(25).fill('single_select'))
    expect(parsed.data.scoring?.[0]?.kind).toBe('declarative')
    const answers = Object.fromEntries(parsed.data.questions.map((q) => [q.id, 'no']))
    const validated = validateQuestionnaireAnswers(parsed.data, answers)
    expect(validated.ok).toBe(true)
    const { scores } = computeScores(parsed.data, answers)
    expect(scores).toEqual([
      {
        name: 'dhi_total',
        value: 0,
        band: undefined,
        subscales: { physical: 0, emotional: 0, functional: 0 },
      },
    ])
  })
})

describe('Mini-Cog parses, validates, and scores', () => {
  it('parses, validates, and scores', () => {
    const parsed = questionnaireSchema.safeParse(MINI_COG_QUESTIONNAIRE)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data.questions.map((q) => q.type)).toEqual([
      'single_select',
      'boolean',
      'boolean',
      'boolean',
      'single_select',
      'free_text',
    ])
    expect(parsed.data.scoring?.[0]?.kind).toBe('declarative')
    const answers = {
      word_list_version: '1',
      recall_word_1: false,
      recall_word_2: false,
      recall_word_3: false,
      clock_draw: 'abnormal',
    }
    const validated = validateQuestionnaireAnswers(parsed.data, answers)
    expect(validated.ok).toBe(true)
    const { scores } = computeScores(parsed.data, answers)
    expect(scores).toEqual([
      { name: 'mini_cog_total', value: 0, band: 'Positive screen', subscales: undefined },
    ])
  })
})

describe('path scoring', () => {
  it('scoreTermIsLookedUpByPath', () => {
    const schema = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'q1',
          type: 'numeric',
          prompt: 'Count',
          required: true,
          sectionId: 'main',
          order: 0,
        },
      ],
      scoring: [{ kind: 'declarative', name: 'n', terms: [{ path: 'q1', weight: 1 }] }],
    })
    const def = schema.scoring?.[0]
    if (def == null || def.kind !== 'declarative') throw new Error('expected declarative')
    const { score } = computeDeclarativeScore(def, schema, { q1: 4 })
    expect(score.value).toBe(4)
  })

  it('subscaleTotalsByPath', () => {
    const schema = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'q1',
          type: 'numeric',
          prompt: 'One',
          required: true,
          sectionId: 'main',
          order: 0,
        },
        {
          id: 'q2',
          type: 'numeric',
          prompt: 'Two',
          required: true,
          sectionId: 'main',
          order: 1,
        },
      ],
      scoring: [
        {
          kind: 'declarative',
          name: 'total',
          terms: [
            { path: 'q1', weight: 1 },
            { path: 'q2', weight: 1 },
          ],
          subscales: [{ name: 'part', termPaths: ['q1'] }],
        },
      ],
    })
    const def = schema.scoring?.[0]
    if (def == null || def.kind !== 'declarative') throw new Error('expected declarative')
    const { score } = computeDeclarativeScore(def, schema, { q1: 2, q2: 3 })
    expect(score.subscales?.part).toBe(2)
    expect(score.value).toBe(5)
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [{ id: 'main', title: 'Main', order: 0 }],
        questions: [
          {
            id: 'q1',
            type: 'numeric',
            prompt: 'One',
            required: true,
            sectionId: 'main',
            order: 0,
          },
        ],
        scoring: [
          {
            kind: 'declarative',
            name: 'total',
            terms: [{ path: 'q1', weight: 1 }],
            subscales: [{ name: 'part', termPaths: ['missing'] }],
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [{ id: 'main', title: 'Main', order: 0 }],
        questions: [
          {
            id: 'q1.constructor',
            type: 'numeric',
            prompt: 'Bad',
            required: true,
            sectionId: 'main',
            order: 0,
          },
        ],
      }).success,
    ).toBe(false)
  })
})

describe('composite scoring', () => {
  it('allowOtherTextIsNotScored', () => {
    const schema = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'hear',
          type: 'single_select',
          prompt: 'How did you hear about us',
          required: true,
          sectionId: 'main',
          order: 0,
          options: [
            { code: 'friend', label: 'Friend' },
            { code: 'other', label: 'Other', allowOther: true },
          ],
        },
      ],
      scoring: [
        {
          kind: 'declarative',
          name: 'source',
          terms: [{ path: 'hear', optionWeights: { friend: 1, other: 2 } }],
        },
      ],
    })
    const { scores } = computeScores(schema, { hear: 'other', 'hear.other': 'radio' })
    expect(scores[0]?.value).toBe(2)
  })

  it('compositeNumericSubFieldScoresByPath', () => {
    const schema = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'onset',
          type: 'composite',
          prompt: 'Onset',
          required: true,
          sectionId: 'main',
          order: 0,
          subFields: [
            {
              id: 'mode',
              type: 'single_select',
              prompt: 'Mode',
              required: true,
              options: [
                { code: 'years', label: 'Years' },
                { code: 'event', label: 'Event' },
              ],
            },
            {
              id: 'years',
              type: 'numeric',
              prompt: 'Years',
              required: true,
              showIf: { operator: 'equals', path: 'onset.mode', value: 'years' },
            },
            {
              id: 'event',
              type: 'free_text',
              prompt: 'Event',
              required: false,
              multiline: false,
              showIf: { operator: 'equals', path: 'onset.mode', value: 'event' },
            },
          ],
        },
      ],
      scoring: [
        { kind: 'declarative', name: 'years', terms: [{ path: 'onset.years', weight: 1 }] },
      ],
    })
    expect(
      computeScores(schema, { 'onset.mode': 'years', 'onset.years': 4 }).scores[0]?.value,
    ).toBe(4)
    expect(computeScores(schema, { onset: 4 }).scores[0]?.value).toBe(0)
  })
})

describe('scale grid scores', () => {
  it('scores a row path and ignores the grid id', () => {
    const schema = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      scaleDefinitions: [
        {
          id: 'likert',
          min: 1,
          max: 7,
          step: 1,
          pointLabels: {
            '1': 'Point 1',
            '2': 'Point 2',
            '3': 'Point 3',
            '4': 'Point 4',
            '5': 'Point 5',
            '6': 'Point 6',
            '7': 'Point 7',
          },
        },
      ],
      questions: [
        {
          id: 'symptoms',
          type: 'scale_grid',
          prompt: 'Symptoms',
          required: true,
          sectionId: 'main',
          order: 0,
          rows: [{ id: 'hearing', prompt: 'Hearing', scaleDefinitionId: 'likert' }],
        },
      ],
      scoring: [
        {
          kind: 'declarative',
          name: 'total',
          terms: [{ path: 'symptoms.hearing', weight: 1 }],
          cutoffs: [{ min: 6, label: 'above' }],
        },
      ],
    })
    const scored = computeScores(schema, { 'symptoms.hearing': 6 })
    expect(scored.scores[0]?.value).toBe(6)
    expect(scored.scores[0]?.band).toBe('above')
    expect(computeScores(schema, { symptoms: 6 }).scores[0]?.value).toBe(0)
  })
})

describe('drillDownScoreSnapshotHasNoPatientIdentifiers', () => {
  it('scores only name, value, band, and subscales from synthetic answers', () => {
    const answers = thiAnswers('yes')
    const { scores } = computeScores(THI_QUESTIONNAIRE, answers)
    expect(scores).toEqual([
      { name: 'thi_total', value: 100, band: 'Catastrophic', subscales: undefined },
    ])
    expect(Object.keys(answers).sort()).toEqual(THI_QUESTIONNAIRE.questions.map((q) => q.id).sort())
    for (const score of scores) {
      expect(Object.keys(score).sort()).toEqual(['band', 'name', 'subscales', 'value'])
      expect(score).not.toHaveProperty('patientId')
      expect(score).not.toHaveProperty('userId')
    }
  })
})
