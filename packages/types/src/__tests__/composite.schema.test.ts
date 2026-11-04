import { describe, expect, it } from 'vitest'
import {
  QUESTION_TYPES,
  questionnaireSchema,
  validateQuestionnaireAnswers,
  type QuestionnaireSchema,
} from '../schemas/questionnaires.js'
import {
  isEmpty,
  priorPaths,
  prune,
  rebaseShowIfPath,
  validateCompositeFields,
  type CompositeQuestion,
} from '../schemas/questionnaires/itemTypes/composite.js'
import * as singleSelectType from '../schemas/questionnaires/itemTypes/singleSelect.js'
import { FREE_TEXT_DEFAULT_MAX } from '../schemas/questionnaires/itemTypes/freeText.js'
import { acceptVisibleAnswers } from '../schemas/questionnaires/acceptVisibleAnswers.js'
import {
  addressablePathsFor,
  isEmptyAnswer,
  optionCodesFor,
} from '../schemas/questionnaires/itemTypes/registry.js'
import * as compositeType from '../schemas/questionnaires/itemTypes/composite.js'

const section = { id: 'main', title: 'Main', order: 0 }

function parse(questions: unknown[], scoring?: unknown): QuestionnaireSchema {
  return questionnaireSchema.parse({
    schemaVersion: 1,
    sections: [section],
    questions,
    scoring,
  })
}

const earSurgery = {
  id: 'ear_surgery',
  type: 'composite',
  prompt: 'Surgery history',
  required: true,
  sectionId: 'main',
  order: 0,
  subFields: [
    {
      id: 'had',
      type: 'boolean',
      prompt: 'Ear surgery',
      required: true,
      trueLabel: 'Yes',
      falseLabel: 'No',
    },
    {
      id: 'details',
      type: 'free_text',
      prompt: 'Details',
      required: true,
      multiline: false,
      showIf: { operator: 'equals', path: 'ear_surgery.had', value: true },
    },
  ],
}

const numberAndUnit = {
  id: 'duration',
  type: 'composite',
  prompt: 'Duration',
  required: true,
  sectionId: 'main',
  order: 0,
  subFields: [
    { id: 'value', type: 'numeric', prompt: 'Number of years', required: true },
    {
      id: 'unit',
      type: 'single_select',
      prompt: 'Unit',
      required: true,
      options: [
        { code: 'years', label: 'Years' },
        { code: 'months', label: 'Months' },
      ],
    },
  ],
}

const onset = {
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
      prompt: 'When did it start',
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
      required: true,
      multiline: false,
      showIf: { operator: 'equals', path: 'onset.mode', value: 'event' },
    },
  ],
}

describe('composite schema', () => {
  it('compositeGroupsThreeShapes', () => {
    const surgery = parse([earSurgery])
    const duration = parse([numberAndUnit])
    const started = parse([onset])
    expect(surgery.schemaVersion).toBe(1)
    expect(duration.schemaVersion).toBe(1)
    expect(started.schemaVersion).toBe(1)
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [section],
        questions: [{ ...earSurgery, subFields: [earSurgery.subFields[0]] }],
      }).success,
    ).toBe(false)
    const nested = {
      ...earSurgery,
      subFields: [
        earSurgery.subFields[0],
        { id: 'inner', type: 'composite', prompt: 'Inner', required: true, subFields: [] },
      ],
    }
    expect(
      questionnaireSchema.safeParse({ schemaVersion: 1, sections: [section], questions: [nested] })
        .success,
    ).toBe(false)
  })

  it('onsetAnswerIsFlatModeYearsOrEvent', () => {
    const schema = parse([onset])
    const ok = validateQuestionnaireAnswers(schema, { 'onset.mode': 'years', 'onset.years': 4 })
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.answers).toEqual({ 'onset.mode': 'years', 'onset.years': 4 })
    const nested = validateQuestionnaireAnswers(schema, {
      'onset.mode': 'years',
      'onset.years': 4,
      onset: { mode: 'years' },
    })
    expect(nested.ok).toBe(false)
    if (!nested.ok) {
      expect(nested.errors).toEqual([
        { questionId: '_unknown', message: 'Unknown answer key', count: 1 },
      ])
    }
  })

  it('allowOtherDoesNotChangeOptionCodesOrWeights', () => {
    const schema = parse(
      [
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
      [
        {
          kind: 'declarative',
          name: 'source',
          terms: [
            { path: 'hear', optionWeights: { friend: 1, other: 2 } },
            { path: 'hear.other', weight: 1 },
          ],
        },
      ],
    )
    const option = schema.questions[0]
    if (option?.type !== 'single_select') throw new Error('expected select')
    expect(option.options[1]).toMatchObject({ code: 'other', allowOther: true })
    expect([...option.options.map((item) => item.code)]).toEqual(['friend', 'other'])
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [section],
        questions: [
          {
            id: 'hear',
            type: 'single_select',
            prompt: 'How did you hear about us',
            required: true,
            sectionId: 'main',
            order: 0,
            options: [
              { code: 'a', label: 'A', allowOther: true },
              { code: 'b', label: 'B', allowOther: true },
            ],
          },
        ],
      }).success,
    ).toBe(false)
  })

  it('compositePathsAreQidSub', () => {
    const surgery = parse([earSurgery]).questions[0]
    const hear = parse([
      {
        id: 'hear',
        type: 'single_select',
        prompt: 'How did you hear about us',
        required: true,
        sectionId: 'main',
        order: 0,
        options: [
          { code: 'clinic', label: 'Clinic' },
          { code: 'other', label: 'Other', allowOther: true },
        ],
      },
    ]).questions[0]
    const plain = parse([
      {
        id: 'hear',
        type: 'single_select',
        prompt: 'How did you hear about us',
        required: true,
        sectionId: 'main',
        order: 0,
        options: [{ code: 'clinic', label: 'Clinic' }],
      },
    ]).questions[0]
    if (surgery == null || hear == null || plain == null) throw new Error('missing')
    expect(addressablePathsFor(surgery)).toEqual(['ear_surgery.had', 'ear_surgery.details'])
    expect(addressablePathsFor(hear)).toEqual(['hear', 'hear.other'])
    expect(addressablePathsFor(plain)).toEqual(['hear'])
  })

  it('compositeValidatorHonorsPathPrefix', () => {
    const def = parse([
      {
        id: 'prior',
        type: 'composite',
        prompt: 'Prior',
        required: true,
        sectionId: 'main',
        order: 0,
        subFields: [
          {
            id: 'choice',
            type: 'single_select',
            prompt: 'Choice',
            required: true,
            options: [
              { code: 'yes', label: 'Yes' },
              { code: 'no', label: 'No' },
            ],
          },
          {
            id: 'extra',
            type: 'free_text',
            prompt: 'Extra',
            required: false,
            multiline: false,
          },
        ],
      },
      {
        ...onset,
        order: 1,
        subFields: [
          ...onset.subFields,
          {
            id: 'note',
            type: 'free_text',
            prompt: 'Note',
            required: false,
            multiline: false,
            showIf: { operator: 'equals', path: 'prior.choice', value: 'yes' },
          },
        ],
      },
    ]).questions[1] as CompositeQuestion
    const raw = {
      'visit.row1.mode': 'years',
      'visit.row1.years': 3,
      'visit.row1.event': 'last spring',
      'onset.mode': 'event',
      'prior.choice': 'yes',
    }
    const hidden = validateCompositeFields(def, raw, 'visit.row1', {})
    expect(hidden.answers['visit.row1.years']).toBe(3)
    expect(hidden.answers['visit.row1.event']).toBeUndefined()
    expect(hidden.answers['visit.row1.note']).toBeUndefined()
    const shown = validateCompositeFields(
      def,
      { ...raw, 'visit.row1.note': 'kept' },
      'visit.row1',
      {
        'prior.choice': 'yes',
      },
    )
    expect(shown.answers['visit.row1.note']).toBe('kept')
    expect(rebaseShowIfPath('onset.mode', 'onset', 'visit.row1')).toBe('visit.row1.mode')
    expect(rebaseShowIfPath('prior.choice', 'onset', 'visit.row1')).toBe('prior.choice')
    expect(QUESTION_TYPES).not.toContain('grid')
    expect(QUESTION_TYPES).not.toContain('matrix')
  })

  it('compositeIsEmptyOnlyWhenEverySubFieldIsEmpty', () => {
    const def = parse([earSurgery]).questions[0] as CompositeQuestion
    expect(isEmpty(def, {})).toBe(true)
    expect(isEmpty(def, { 'ear_surgery.had': false })).toBe(false)
    expect(isEmpty(def, { 'ear_surgery.details': '   ' })).toBe(true)
    const numeric = parse([numberAndUnit]).questions[0] as CompositeQuestion
    expect(isEmpty(numeric, { 'duration.value': 0 })).toBe(false)
  })

  it('compositePruneDropsHiddenSubFieldOnly', () => {
    const def = parse([earSurgery]).questions[0] as CompositeQuestion
    expect(prune(def, { 'ear_surgery.had': false, 'ear_surgery.details': 'secret' })).toEqual({
      'ear_surgery.had': false,
    })
    const plain = singleSelectType.definitionSchema.parse({
      id: 'hear',
      type: 'single_select',
      prompt: 'Hear',
      required: true,
      sectionId: 'main',
      order: 0,
      options: [{ code: 'clinic', label: 'Clinic' }],
    })
    const value = 'clinic'
    expect(singleSelectType.prune(plain, value)).toBe(value)
    const flagged = singleSelectType.definitionSchema.parse({
      ...plain,
      id: 'hear',
      options: [
        { code: 'clinic', label: 'Clinic' },
        { code: 'other', label: 'Other', allowOther: true },
      ],
    })
    const code = 'clinic'
    expect(singleSelectType.prune(flagged, code)).toBe(code)
    const walked = acceptVisibleAnswers(
      parse([
        {
          id: 'hear',
          type: 'single_select',
          prompt: 'Hear',
          required: true,
          sectionId: 'main',
          order: 0,
          options: [
            { code: 'clinic', label: 'Clinic' },
            { code: 'other', label: 'Other', allowOther: true },
          ],
        },
      ]),
      { hear: 'clinic', 'hear.other': 'nope' },
    )
    expect(walked.answers).toEqual({ hear: 'clinic' })
  })

  it('compositeRejectsReservedSubFieldIds', () => {
    for (const id of ['constructor', 'prototype', '__proto__']) {
      const result = questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [section],
        questions: [
          {
            ...earSurgery,
            subFields: [{ ...earSurgery.subFields[0], id }, earSurgery.subFields[1]],
          },
        ],
      })
      expect(result.success).toBe(false)
    }
  })

  it('subFieldShowIfRejectsLaterSiblingAndAllowsEarlier', () => {
    expect(parse([onset]).questions).toHaveLength(1)
    const later = questionnaireSchema.safeParse({
      schemaVersion: 1,
      sections: [section],
      questions: [
        {
          ...onset,
          subFields: onset.subFields.map((sub) =>
            sub.id === 'mode'
              ? { ...sub, showIf: { operator: 'equals', path: 'onset.years', value: 1 } }
              : sub,
          ),
        },
      ],
    })
    expect(later.success).toBe(false)
    const same = questionnaireSchema.safeParse({
      schemaVersion: 1,
      sections: [section],
      questions: [
        {
          ...onset,
          subFields: onset.subFields.map((sub) =>
            sub.id === 'years'
              ? { ...sub, showIf: { operator: 'equals', path: 'onset.years', value: 1 } }
              : sub,
          ),
        },
      ],
    })
    expect(same.success).toBe(false)
    const future = questionnaireSchema.safeParse({
      schemaVersion: 1,
      sections: [section],
      questions: [
        onset,
        {
          id: 'later',
          type: 'free_text',
          prompt: 'Later',
          required: false,
          sectionId: 'main',
          order: 1,
          multiline: false,
        },
      ],
    })
    expect(future.success).toBe(true)
    const pointsLater = questionnaireSchema.safeParse({
      schemaVersion: 1,
      sections: [section],
      questions: [
        {
          ...onset,
          subFields: onset.subFields.map((sub) =>
            sub.id === 'event'
              ? { ...sub, showIf: { operator: 'equals', path: 'later', value: 'x' } }
              : sub,
          ),
        },
        {
          id: 'later',
          type: 'free_text',
          prompt: 'Later',
          required: false,
          sectionId: 'main',
          order: 1,
          multiline: false,
        },
      ],
    })
    expect(pointsLater.success).toBe(false)
    const earlierQuestion = parse([
      {
        id: 'gate',
        type: 'boolean',
        prompt: 'Gate',
        required: true,
        sectionId: 'main',
        order: 0,
      },
      {
        ...onset,
        order: 1,
        subFields: onset.subFields.map((sub) =>
          sub.id === 'event'
            ? { ...sub, showIf: { operator: 'equals', path: 'gate', value: true } }
            : sub,
        ),
      },
    ])
    expect(earlierQuestion.questions).toHaveLength(2)
    const questionIdRule = questionnaireSchema.safeParse({
      schemaVersion: 1,
      sections: [section],
      questions: [
        {
          ...onset,
          subFields: onset.subFields.map((sub) =>
            sub.id === 'years'
              ? { ...sub, showIf: { operator: 'equals', questionId: 'mode', value: 'years' } }
              : sub,
          ),
        },
      ],
    })
    expect(questionIdRule.success).toBe(false)
  })

  it('compositeQuestionShowIfCannotTargetOwnSubFields', () => {
    const def = parse([onset]).questions[0] as CompositeQuestion
    expect(priorPaths(def)).toEqual(['onset', 'onset.mode', 'onset.years', 'onset.event'])
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [section],
        questions: [{ ...onset, showIf: { operator: 'equals', path: 'onset.years', value: 1 } }],
      }).success,
    ).toBe(false)
    expect(
      parse([
        {
          id: 'gate',
          type: 'boolean',
          prompt: 'Gate',
          required: true,
          sectionId: 'main',
          order: 0,
        },
        { ...onset, order: 1, showIf: { operator: 'equals', path: 'gate', value: true } },
      ]).questions,
    ).toHaveLength(2)
  })

  it('subFieldsAcceptScaleAndDateAndRejectFile', () => {
    expect(
      parse([
        {
          id: 'when',
          type: 'composite',
          prompt: 'When',
          required: true,
          sectionId: 'main',
          order: 0,
          subFields: [
            { id: 'score', type: 'scale', prompt: 'Score', required: true, min: 0, max: 5 },
            { id: 'on', type: 'date', prompt: 'On', required: true },
          ],
        },
      ]).questions,
    ).toHaveLength(1)
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [section],
        questions: [
          {
            id: 'fileq',
            type: 'composite',
            prompt: 'File',
            required: true,
            sectionId: 'main',
            order: 0,
            subFields: [
              { id: 'had', type: 'boolean', prompt: 'Had', required: true },
              { id: 'upload', type: 'file', prompt: 'Upload', required: true },
            ],
          },
        ],
      }).success,
    ).toBe(false)
  })

  it('duplicateSubFieldIdFailsParse', () => {
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [section],
        questions: [
          {
            ...earSurgery,
            subFields: [earSurgery.subFields[0], { ...earSurgery.subFields[1], id: 'had' }],
          },
        ],
      }).success,
    ).toBe(false)
  })

  it('subFieldSelectTermRequiresOptionWeights', () => {
    const questions = [numberAndUnit]
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [section],
        questions,
        scoring: [
          { kind: 'declarative', name: 'unit', terms: [{ path: 'duration.unit', weight: 1 }] },
        ],
      }).success,
    ).toBe(false)
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [section],
        questions,
        scoring: [
          {
            kind: 'declarative',
            name: 'unit',
            terms: [{ path: 'duration.unit', optionWeights: { years: 1, extra: 2 } }],
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      parse(questions, [
        { kind: 'declarative', name: 'value', terms: [{ path: 'duration.value', weight: 1 }] },
      ]).scoring,
    ).toHaveLength(1)
  })

  it('siblingMultiSelectEqualsUsesIncludes', () => {
    const schema = parse([
      {
        id: 'symptoms',
        type: 'composite',
        prompt: 'Symptoms',
        required: true,
        sectionId: 'main',
        order: 0,
        subFields: [
          {
            id: 'which',
            type: 'multi_select',
            prompt: 'Which',
            required: true,
            options: [
              { code: 'pain', label: 'Pain' },
              { code: 'ringing', label: 'Ringing' },
            ],
          },
          {
            id: 'details',
            type: 'free_text',
            prompt: 'Details',
            required: false,
            multiline: false,
            showIf: { operator: 'equals', path: 'symptoms.which', value: 'pain' },
          },
        ],
      },
    ])
    const shown = validateQuestionnaireAnswers(schema, {
      'symptoms.which': ['pain'],
      'symptoms.details': 'left',
    })
    expect(shown.ok).toBe(true)
    if (shown.ok) expect(shown.answers['symptoms.details']).toBe('left')
    const hidden = validateQuestionnaireAnswers(schema, {
      'symptoms.which': ['ringing'],
      'symptoms.details': 'left',
    })
    expect(hidden.ok).toBe(true)
    if (hidden.ok) expect(hidden.answers['symptoms.details']).toBeUndefined()
  })

  it('coversCompositeDisplayAndOtherText', () => {
    const def = parse([earSurgery]).questions[0] as CompositeQuestion
    expect(isEmpty(def, null)).toBe(true)
    expect(isEmpty(def, [])).toBe(true)
    expect(prune(def, null)).toEqual({})
    expect(compositeType.answerSchema(def).safeParse('x').success).toBe(false)
    expect(compositeType.formatAnswer(def, null)).toBe('null')
    expect(compositeType.formatAnswer(def, ['x'])).toBe('x')
    expect(
      compositeType.formatAnswer(def, { 'ear_surgery.had': false, 'ear_surgery.details': 'left' }),
    ).toContain('Ear surgery')
    expect(isEmptyAnswer(def, {})).toBe(true)
    const select = parse([
      {
        id: 'hear',
        type: 'single_select',
        prompt: 'Hear',
        required: true,
        sectionId: 'main',
        order: 0,
        options: [{ code: 'clinic', label: 'Clinic' }],
      },
    ]).questions[0]
    if (select == null) throw new Error('missing select')
    expect(optionCodesFor(select)?.has('clinic')).toBe(true)
    const flagged = parse([
      {
        id: 'hear',
        type: 'multi_select',
        prompt: 'Hear',
        required: true,
        sectionId: 'main',
        order: 0,
        options: [
          { code: 'clinic', label: 'Clinic' },
          { code: 'other', label: 'Other', allowOther: true },
        ],
      },
      {
        id: 'same',
        type: 'free_text',
        prompt: 'Same order',
        required: false,
        sectionId: 'main',
        order: 0,
        multiline: false,
      },
    ])
    const selected = validateQuestionnaireAnswers(flagged, {
      hear: ['other'],
      'hear.other': 'radio',
    })
    expect(selected.ok).toBe(true)
    if (selected.ok) expect(selected.answers['hear.other']).toBe('radio')
    const atCap = validateQuestionnaireAnswers(flagged, {
      hear: ['other'],
      'hear.other': 'x'.repeat(FREE_TEXT_DEFAULT_MAX),
      same: 'y'.repeat(FREE_TEXT_DEFAULT_MAX),
    })
    expect(atCap.ok).toBe(true)
    const tooLong = validateQuestionnaireAnswers(flagged, {
      hear: ['other'],
      'hear.other': 'x'.repeat(FREE_TEXT_DEFAULT_MAX + 1),
      same: 'y'.repeat(FREE_TEXT_DEFAULT_MAX),
    })
    expect(tooLong.ok).toBe(false)
    if (!tooLong.ok) {
      expect(tooLong.errors).toEqual([{ questionId: 'hear.other', message: 'Answer is too long' }])
    }
    const freeTextOver = validateQuestionnaireAnswers(flagged, {
      hear: ['clinic'],
      same: 'y'.repeat(FREE_TEXT_DEFAULT_MAX + 1),
    })
    expect(freeTextOver.ok).toBe(false)
    if (!freeTextOver.ok) {
      expect(freeTextOver.errors).toEqual([{ questionId: 'same', message: 'Answer is too long' }])
    }
  })

  it('subFieldIdIsOneSegment', () => {
    const longId = `a${'b'.repeat(63)}`
    expect(longId).toHaveLength(64)
    expect(
      parse([
        {
          ...earSurgery,
          subFields: [
            { ...earSurgery.subFields[0], id: longId },
            {
              ...earSurgery.subFields[1],
              showIf: { operator: 'equals', path: `ear_surgery.${longId}`, value: true },
            },
          ],
        },
      ]).questions,
    ).toHaveLength(1)
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [section],
        questions: [
          {
            ...earSurgery,
            subFields: [
              { ...earSurgery.subFields[0], id: `a${'b'.repeat(64)}` },
              earSurgery.subFields[1],
            ],
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      questionnaireSchema.safeParse({
        schemaVersion: 1,
        sections: [section],
        questions: [
          {
            ...earSurgery,
            subFields: [{ ...earSurgery.subFields[0], id: 'has.dot' }, earSurgery.subFields[1]],
          },
        ],
      }).success,
    ).toBe(false)
  })
})
