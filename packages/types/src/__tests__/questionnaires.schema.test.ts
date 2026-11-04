import { describe, expect, it } from 'vitest'
import {
  questionnaireSchema,
  acceptVisibleAnswers,
  validateQuestionnaireAnswers,
  evaluateShowIf,
  parseQuestionnaireSchema,
  pruneToVisibleAnswers,
  normalizeQuestionnaireSchemaForRender,
} from '../schemas/questionnaires.js'
import {
  TEST_ALL_TYPES_QUESTIONNAIRE,
  TEST_ALL_TYPES_QUESTIONNAIRE_SLUG,
} from '../fixtures/testAllTypesQuestionnaire.js'
import {
  CLINIC_PERSONA_QUESTIONNAIRE,
  CLINIC_PERSONA_QUESTIONNAIRE_SLUG,
} from '../fixtures/clinicPersonaQuestionnaire.js'
import { THI_QUESTIONNAIRE, THI_QUESTIONNAIRE_SLUG } from '../fixtures/thiQuestionnaire.js'
import { DHI_QUESTIONNAIRE, DHI_QUESTIONNAIRE_SLUG } from '../fixtures/dhiQuestionnaire.js'
import {
  MINI_COG_QUESTIONNAIRE,
  MINI_COG_QUESTIONNAIRE_SLUG,
} from '../fixtures/miniCogQuestionnaire.js'

describe('questionnaireSchema', () => {
  it('accepts the all-types test questionnaire fixture', () => {
    const r = questionnaireSchema.safeParse(TEST_ALL_TYPES_QUESTIONNAIRE)
    expect(r.success).toBe(true)
  })

  it('accepts the clinic persona assessment fixture', () => {
    const r = questionnaireSchema.safeParse(CLINIC_PERSONA_QUESTIONNAIRE)
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.questions).toHaveLength(32)
      expect(r.data.sections).toHaveLength(7)
      expect(r.data.scoring?.[0]?.kind).toBe('module')
    }
  })

  it('accepts the THI fixture', () => {
    const r = questionnaireSchema.safeParse(THI_QUESTIONNAIRE)
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.questions).toHaveLength(25)
      expect(r.data.scoring?.[0]?.kind).toBe('declarative')
    }
  })

  it('accepts the DHI fixture', () => {
    const r = questionnaireSchema.safeParse(DHI_QUESTIONNAIRE)
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.questions).toHaveLength(25)
      const scoring = r.data.scoring?.[0]
      expect(scoring?.kind).toBe('declarative')
      if (scoring?.kind === 'declarative') {
        expect(scoring.subscales).toHaveLength(3)
      }
    }
  })

  it('accepts the Mini-Cog fixture', () => {
    const r = questionnaireSchema.safeParse(MINI_COG_QUESTIONNAIRE)
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.questions).toHaveLength(6)
      expect(r.data.scoring?.[0]?.kind).toBe('declarative')
    }
  })

  it('exports stable launch drill-down slugs', () => {
    expect(THI_QUESTIONNAIRE_SLUG).toBe('thi')
    expect(DHI_QUESTIONNAIRE_SLUG).toBe('dhi')
    expect(MINI_COG_QUESTIONNAIRE_SLUG).toBe('mini-cog')
  })

  it('exports stable clinic persona slug', () => {
    expect(CLINIC_PERSONA_QUESTIONNAIRE_SLUG).toBe('clinic-persona-assess')
  })

  it('rejects duplicate question ids', () => {
    const bad = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      questions: [
        TEST_ALL_TYPES_QUESTIONNAIRE.questions[0],
        { ...TEST_ALL_TYPES_QUESTIONNAIRE.questions[0] },
      ],
    }
    const r = questionnaireSchema.safeParse(bad)
    expect(r.success).toBe(false)
  })

  it('exports stable test slug', () => {
    expect(TEST_ALL_TYPES_QUESTIONNAIRE_SLUG).toBe('test-all-types')
  })

  it('accepts attribution with short text only', () => {
    const withShort = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      attribution: { shortText: '© Example Instrument. Used with permission.' },
    }
    expect(questionnaireSchema.safeParse(withShort).success).toBe(true)
  })

  it('accepts attribution with short and full text', () => {
    const withFull = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      attribution: {
        shortText: '© Example Instrument. Used with permission.',
        fullText: 'Full licensing terms and attribution details…',
        modalTitle: 'Instrument licensing',
      },
    }
    expect(questionnaireSchema.safeParse(withFull).success).toBe(true)
  })

  it('rejects empty attribution shortText', () => {
    const bad = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      attribution: { shortText: '' },
    }
    expect(questionnaireSchema.safeParse(bad).success).toBe(false)
  })

  it('rejects overlapping score cutoffs', () => {
    const bad = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      scoring: [
        {
          kind: 'declarative' as const,
          name: 'bad_score',
          terms: [{ path: 'satisfaction', weight: 1 }],
          cutoffs: [
            { max: 10, label: 'Low' },
            { min: 10, max: 20, label: 'Medium' },
          ],
        },
      ],
    }
    expect(questionnaireSchema.safeParse(bad).success).toBe(false)
  })

  it('requires optionWeights for select scoring terms', () => {
    const bad = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      scoring: [
        {
          kind: 'declarative' as const,
          name: 'bad_score',
          terms: [{ path: 'preferred_contact', weight: 1 }],
        },
      ],
    }
    expect(questionnaireSchema.safeParse(bad).success).toBe(false)
  })

  it('rejects invalid showIf option code', () => {
    const bad = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      questions: TEST_ALL_TYPES_QUESTIONNAIRE.questions.map((q) =>
        q.id === 'phone_number'
          ? {
              ...q,
              showIf: {
                operator: 'equals' as const,
                path: 'preferred_contact',
                value: 'fax',
              },
            }
          : q,
      ),
    }
    expect(questionnaireSchema.safeParse(bad).success).toBe(false)
  })
})

describe('evaluateShowIf', () => {
  it('equals operator matches', () => {
    expect(
      evaluateShowIf(
        { operator: 'equals', path: 'preferred_contact', value: 'phone' },
        { preferred_contact: 'phone' },
      ),
    ).toBe(true)
    expect(
      evaluateShowIf(
        { operator: 'equals', path: 'preferred_contact', value: 'phone' },
        { preferred_contact: 'email' },
      ),
    ).toBe(false)
  })

  it('in operator matches array membership on multi-select answer', () => {
    expect(
      evaluateShowIf(
        { operator: 'in', path: 'interests', values: ['hearing'] },
        { interests: ['hearing', 'balance'] },
      ),
    ).toBe(true)
  })

  it('answered operator checks presence', () => {
    expect(evaluateShowIf({ operator: 'answered', path: 'comments' }, { comments: 'hi' })).toBe(
      true,
    )
    expect(evaluateShowIf({ operator: 'answered', path: 'comments' }, {})).toBe(false)
  })
})

function visibleIds(
  schema: Parameters<typeof acceptVisibleAnswers>[0],
  answers: Parameters<typeof acceptVisibleAnswers>[1],
): string[] {
  return acceptVisibleAnswers(schema, answers).questions.map((question) => question.id)
}

describe('visibleQuestions', () => {
  it('hides conditional questions when rule fails', () => {
    const ids = visibleIds(TEST_ALL_TYPES_QUESTIONNAIRE, {
      preferred_contact: 'email',
      interests: ['balance'],
    })
    expect(ids).not.toContain('phone_number')
    expect(ids).not.toContain('followup_detail')
  })

  it('shows conditional questions when rule passes', () => {
    const ids = visibleIds(TEST_ALL_TYPES_QUESTIONNAIRE, {
      preferred_contact: 'phone',
      interests: ['hearing'],
    })
    expect(ids).toContain('phone_number')
    expect(ids).toContain('followup_detail')
  })

  it('visibleQuestionsIsTransitive', () => {
    const schema = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'gate',
          type: 'single_select',
          prompt: 'Gate',
          required: true,
          sectionId: 'main',
          order: 0,
          options: [
            { code: 'yes', label: 'Yes' },
            { code: 'no', label: 'No' },
          ],
        },
        {
          id: 'detail',
          type: 'free_text',
          prompt: 'Detail',
          required: false,
          sectionId: 'main',
          order: 1,
          multiline: false,
          showIf: { operator: 'equals', path: 'gate', value: 'yes' },
        },
        {
          id: 'follow',
          type: 'free_text',
          prompt: 'Follow',
          required: false,
          sectionId: 'main',
          order: 2,
          multiline: false,
          showIf: { operator: 'not_equals', path: 'detail', value: 'skip' },
        },
      ],
    })
    expect(visibleIds(schema, { gate: 'no', detail: 'show-me', follow: 'leak' })).toEqual(['gate'])
    expect(visibleIds(schema, { gate: 'yes', detail: 'keep', follow: 'ok' })).toEqual([
      'gate',
      'detail',
      'follow',
    ])
    expect(visibleIds(schema, { gate: 'yes', detail: 'skip', follow: 'nope' })).toEqual([
      'gate',
      'detail',
    ])
    expect(visibleIds(schema, { gate: 'yes' })).toEqual(['gate', 'detail'])
  })
})

describe('validateQuestionnaireAnswers', () => {
  const validAnswers = {
    preferred_contact: 'email',
    interests: ['hearing'],
    years_experience: 5,
    satisfaction: 4,
    start_date: '2024-06-01',
    newsletter: true,
  }

  it('accepts valid complete answers', () => {
    const r = validateQuestionnaireAnswers(TEST_ALL_TYPES_QUESTIONNAIRE, validAnswers)
    expect(r.ok).toBe(true)
  })

  it('rejects missing required fields', () => {
    const r = validateQuestionnaireAnswers(TEST_ALL_TYPES_QUESTIONNAIRE, {
      preferred_contact: 'email',
    })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.errors.length).toBeGreaterThan(0)
    }
  })

  it('requires phone_number when preferred_contact is phone', () => {
    const r = validateQuestionnaireAnswers(TEST_ALL_TYPES_QUESTIONNAIRE, {
      ...validAnswers,
      preferred_contact: 'phone',
    })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.errors.some((e) => e.questionId === 'phone_number')).toBe(true)
    }
  })

  it('parseQuestionnaireSchema round-trips fixture', () => {
    const parsed = parseQuestionnaireSchema(TEST_ALL_TYPES_QUESTIONNAIRE)
    expect(parsed.schemaVersion).toBe(1)
    expect(parsed.questions).toHaveLength(9)
  })

  it('prunes hidden answers on successful validation', () => {
    const r = validateQuestionnaireAnswers(TEST_ALL_TYPES_QUESTIONNAIRE, {
      ...validAnswers,
      preferred_contact: 'email',
      phone_number: '555-0100',
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.answers.phone_number).toBeUndefined()
    }
  })
})

describe('pruneToVisibleAnswers', () => {
  it('drops answers for questions hidden by showIf', () => {
    const pruned = pruneToVisibleAnswers(TEST_ALL_TYPES_QUESTIONNAIRE, {
      preferred_contact: 'email',
      interests: ['balance'],
      phone_number: '555-0100',
      followup_detail: 'hidden',
    })
    expect(pruned.phone_number).toBeUndefined()
    expect(pruned.followup_detail).toBeUndefined()
    expect(pruned.preferred_contact).toBe('email')
  })
})

describe('required presence versus show-if answered', () => {
  const validAnswers = {
    preferred_contact: 'email',
    interests: ['hearing'],
    years_experience: 5,
    satisfaction: 4,
    start_date: '2024-06-01',
    newsletter: true,
  }

  it('requiredBooleanFalseIsPresent', () => {
    const r = validateQuestionnaireAnswers(TEST_ALL_TYPES_QUESTIONNAIRE, {
      ...validAnswers,
      newsletter: false,
    })
    expect(r.ok).toBe(true)
  })

  it('requiredNumericZeroIsPresent', () => {
    const r = validateQuestionnaireAnswers(TEST_ALL_TYPES_QUESTIONNAIRE, {
      ...validAnswers,
      years_experience: 0,
    })
    expect(r.ok).toBe(true)
  })

  it('whitespaceAndEmptyArrayCountAsAnswered', () => {
    expect(evaluateShowIf({ operator: 'answered', path: 'comments' }, { comments: '   ' })).toBe(
      true,
    )
    expect(evaluateShowIf({ operator: 'answered', path: 'interests' }, { interests: [] })).toBe(
      true,
    )

    const whitespace = validateQuestionnaireAnswers(TEST_ALL_TYPES_QUESTIONNAIRE, {
      ...validAnswers,
      preferred_contact: '   ',
    })
    expect(whitespace.ok).toBe(false)
    if (!whitespace.ok) {
      expect(whitespace.errors.some((e) => e.questionId === 'preferred_contact')).toBe(true)
    }

    const emptyArray = validateQuestionnaireAnswers(TEST_ALL_TYPES_QUESTIONNAIRE, {
      ...validAnswers,
      interests: [],
    })
    expect(emptyArray.ok).toBe(false)
    if (!emptyArray.ok) {
      expect(emptyArray.errors.some((e) => e.questionId === 'interests')).toBe(true)
    }
  })
})

describe('select scoring and show-if option codes', () => {
  it('selectTermWithoutOptionWeightsFailsParse', () => {
    const bad = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      scoring: [
        {
          kind: 'declarative' as const,
          name: 'bad_score',
          terms: [{ path: 'interests', weight: 1 }],
        },
      ],
    }
    expect(questionnaireSchema.safeParse(bad).success).toBe(false)
  })

  it('selectTermRejectsUnknownWeightKey', () => {
    const bad = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      scoring: [
        {
          kind: 'declarative' as const,
          name: 'bad_score',
          terms: [{ path: 'preferred_contact', optionWeights: { email: 1, fax: 9 } }],
        },
      ],
    }
    expect(questionnaireSchema.safeParse(bad).success).toBe(false)
  })

  it('showIfEqualsRejectsUnknownOptionCode', () => {
    const bad = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      questions: TEST_ALL_TYPES_QUESTIONNAIRE.questions.map((q) =>
        q.id === 'phone_number'
          ? {
              ...q,
              showIf: {
                operator: 'equals' as const,
                path: 'preferred_contact',
                value: 'fax',
              },
            }
          : q,
      ),
    }
    expect(questionnaireSchema.safeParse(bad).success).toBe(false)
  })
})

describe('normalizeQuestionnaireSchemaForRender', () => {
  it('parseFailureRendersUpdateRequired', () => {
    const normalized = normalizeQuestionnaireSchemaForRender({ version: 1, fields: [] })
    expect(normalized.status).toBe('update-required')
  })

  it('passes through valid questionnaire schema', () => {
    const normalized = normalizeQuestionnaireSchemaForRender(TEST_ALL_TYPES_QUESTIONNAIRE)
    expect(normalized.status).toBe('schema')
    if (normalized.status === 'schema') {
      expect(normalized.schema.questions).toHaveLength(9)
    }
  })
})

function twoQuestionSchema(showIf: {
  operator: 'equals' | 'not_equals'
  path: string
  value: string
}) {
  return {
    schemaVersion: 1 as const,
    sections: [{ id: 'main', title: 'Main', order: 0 }],
    questions: [
      {
        id: 'preferred_contact',
        type: 'single_select' as const,
        prompt: 'How should we reach you?',
        required: true,
        sectionId: 'main',
        order: 0,
        options: [
          { code: 'phone', label: 'Phone' },
          { code: 'email', label: 'Email' },
        ],
      },
      {
        id: 'detail',
        type: 'free_text' as const,
        prompt: 'Details',
        required: false,
        sectionId: 'main',
        order: 1,
        maxLength: 20,
        multiline: false,
        showIf,
      },
    ],
  }
}

describe('showIf paths', () => {
  it('showIfRejectsSameQuestionAndLaterQuestion', () => {
    const same = questionnaireSchema.safeParse(
      twoQuestionSchema({ operator: 'equals', path: 'detail', value: 'x' }),
    )
    expect(same.success).toBe(false)
    const later = {
      schemaVersion: 1 as const,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'first',
          type: 'boolean' as const,
          prompt: 'First',
          required: true,
          sectionId: 'main',
          order: 0,
          trueLabel: 'Yes',
          falseLabel: 'No',
          showIf: { operator: 'equals' as const, path: 'second', value: 'yes' },
        },
        {
          id: 'second',
          type: 'boolean' as const,
          prompt: 'Second',
          required: true,
          sectionId: 'main',
          order: 1,
          trueLabel: 'Yes',
          falseLabel: 'No',
        },
      ],
    }
    expect(questionnaireSchema.safeParse(later).success).toBe(false)
    expect(
      questionnaireSchema.safeParse(
        twoQuestionSchema({ operator: 'equals', path: 'preferred_contact', value: 'phone' }),
      ).success,
    ).toBe(true)
  })

  it('equalsSingleSelectKeepsScalarComparison', () => {
    expect(
      evaluateShowIf(
        { operator: 'equals', path: 'preferred_contact', value: 'phone' },
        { preferred_contact: 'phone' },
      ),
    ).toBe(true)
    expect(
      evaluateShowIf(
        { operator: 'equals', path: 'preferred_contact', value: 'phone' },
        { preferred_contact: 'email' },
      ),
    ).toBe(false)
    expect(
      evaluateShowIf(
        { operator: 'equals', path: 'preferred_contact', value: 'phone' },
        { preferred_contact: 'phon' },
      ),
    ).toBe(false)
  })

  it('equalsMultiSelectMeansOptionIsSelected', () => {
    expect(
      evaluateShowIf(
        { operator: 'equals', path: 'interests', value: 'hearing' },
        { interests: ['hearing', 'balance'] },
      ),
    ).toBe(true)
    expect(
      evaluateShowIf(
        { operator: 'equals', path: 'interests', value: 'hearing' },
        { interests: ['balance'] },
      ),
    ).toBe(false)
  })

  it('notEqualsSingleSelectKeepsScalarComparison', () => {
    expect(
      evaluateShowIf(
        { operator: 'not_equals', path: 'preferred_contact', value: 'phone' },
        { preferred_contact: 'email' },
      ),
    ).toBe(true)
    expect(
      evaluateShowIf(
        { operator: 'not_equals', path: 'preferred_contact', value: 'phone' },
        { preferred_contact: 'phone' },
      ),
    ).toBe(false)
    expect(
      evaluateShowIf(
        { operator: 'not_equals', path: 'preferred_contact', value: 'phon' },
        { preferred_contact: 'phone' },
      ),
    ).toBe(true)
  })

  it('notEqualsMultiSelectMeansOptionIsNotSelected', () => {
    expect(
      evaluateShowIf(
        { operator: 'not_equals', path: 'interests', value: 'hearing' },
        { interests: ['balance'] },
      ),
    ).toBe(true)
    expect(
      evaluateShowIf(
        { operator: 'not_equals', path: 'interests', value: 'hearing' },
        { interests: ['hearing', 'balance'] },
      ),
    ).toBe(false)
  })

  it('scoreTermRejectsUnknownPath', () => {
    const bad = {
      ...TEST_ALL_TYPES_QUESTIONNAIRE,
      scoring: [
        {
          kind: 'declarative' as const,
          name: 'typo_score',
          terms: [{ path: 'satisfacton', weight: 1 }],
        },
      ],
    }
    expect(questionnaireSchema.safeParse(bad).success).toBe(false)
  })

  it('emptyQuestionListParses', () => {
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [{ id: 'main', title: 'Main', order: 0 }],
        questions: [],
      }).success,
    ).toBe(true)
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        questions: [],
      }).success,
    ).toBe(false)
  })
})
