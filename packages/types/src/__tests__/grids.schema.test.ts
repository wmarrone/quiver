import { describe, expect, it } from 'vitest'
import {
  questionnaireSchema,
  validateQuestionnaireAnswers,
  type QuestionnaireSchema,
} from '../schemas/questionnaires.js'
import { addressablePathsFor } from '../schemas/questionnaires/itemTypes/registry.js'
import { fieldChecks } from '../schemas/questionnaires/fieldChecks.js'
import { scaleDocumentIssues } from '../schemas/questionnaires/itemTypes/scaleGrid.js'
import {
  ownPointLabel,
  pointLabelIssues,
  scaleBoundsIssue,
  scalePointCount,
  scalePointValues,
} from '../schemas/questionnaires/itemTypes/scalePoints.js'
import * as scaleType from '../schemas/questionnaires/itemTypes/scale.js'
import * as scaleGridType from '../schemas/questionnaires/itemTypes/scaleGrid.js'
import * as rowGridType from '../schemas/questionnaires/itemTypes/rowGrid.js'

const section = { id: 'main', title: 'Main', order: 0 }

function pointLabels(min: number, max: number, step = 1): Record<string, string> {
  const labels: Record<string, string> = {}
  for (let value = min; value <= max; value += step) labels[String(value)] = `Point ${value}`
  return labels
}

function parse(questions: unknown[], extra: Record<string, unknown> = {}): QuestionnaireSchema {
  return questionnaireSchema.parse({
    schemaVersion: 1,
    sections: [section],
    questions,
    ...extra,
  })
}

function tryParse(questions: unknown[], extra: Record<string, unknown> = {}) {
  return questionnaireSchema.safeParse({
    schemaVersion: 1,
    sections: [section],
    questions,
    ...extra,
  })
}

const likert = {
  id: 'likert',
  min: 1,
  max: 7,
  step: 1,
  pointLabels: pointLabels(1, 7),
}

function scaleGrid(
  rows: unknown[] = [
    { id: 'hearing', prompt: 'Hearing', scaleDefinitionId: 'likert' },
    { id: 'tinnitus', prompt: 'Tinnitus', scaleDefinitionId: 'likert' },
  ],
) {
  return {
    id: 'symptoms',
    type: 'scale_grid',
    prompt: 'Symptoms',
    required: true,
    sectionId: 'main',
    order: 0,
    rows,
  }
}

const had = {
  id: 'had',
  type: 'single_select',
  prompt: 'Had it',
  required: true,
  options: [
    { code: 'yes', label: 'Yes' },
    { code: 'no', label: 'No' },
  ],
}

const details = {
  id: 'details',
  type: 'free_text',
  prompt: 'Details',
  required: true,
  multiline: false,
  showIf: { operator: 'equals', path: 'conditions.had', value: 'yes' },
}

const meds = {
  id: 'meds',
  type: 'free_text',
  prompt: 'Medications',
  required: false,
  multiline: false,
}

function rowGrid(
  columns: unknown[] = [had, details, meds],
  rows: unknown[] = [{ id: 'tinnitus', prompt: 'Tinnitus' }],
) {
  return {
    id: 'conditions',
    type: 'row_grid',
    prompt: 'Conditions',
    required: true,
    sectionId: 'main',
    order: 0,
    rows,
    columns,
  }
}

describe('rating grid schema', () => {
  it('parses a seven point scale definition and a scale grid row', () => {
    const schema = parse([scaleGrid()], { scaleDefinitions: [likert] })
    expect(schema.schemaVersion).toBe(1)
    expect(schema.scaleDefinitions?.[0]?.id).toBe('likert')
    const missing = { ...pointLabels(1, 7) }
    delete missing['4']
    expect(
      tryParse([scaleGrid()], {
        scaleDefinitions: [{ ...likert, pointLabels: missing }],
      }).success,
    ).toBe(false)
  })

  it('parses exactly 11 points and rejects 12 points before the walk', () => {
    expect(
      tryParse([scaleGrid()], {
        scaleDefinitions: [
          { id: 'likert', min: 0, max: 10, step: 1, pointLabels: pointLabels(0, 10) },
        ],
      }).success,
    ).toBe(true)
    expect(
      tryParse([scaleGrid()], {
        scaleDefinitions: [
          { id: 'likert', min: 0, max: 11, step: 1, pointLabels: pointLabels(0, 11) },
        ],
      }).success,
    ).toBe(false)
  })

  it('rejects a step of 0, a negative step, and max below min', () => {
    expect(
      tryParse([scaleGrid()], {
        scaleDefinitions: [{ ...likert, step: 0 }],
      }).success,
    ).toBe(false)
    expect(
      tryParse([scaleGrid()], {
        scaleDefinitions: [{ ...likert, step: -1 }],
      }).success,
    ).toBe(false)
    expect(
      tryParse([scaleGrid()], {
        scaleDefinitions: [{ ...likert, min: 7, max: 1 }],
      }).success,
    ).toBe(false)
  })

  it('rejects more than 20 scale definitions', () => {
    const many = Array.from({ length: 21 }, (_, index) => ({
      id: `d${index}`,
      min: 1,
      max: 2,
      step: 1,
      pointLabels: pointLabels(1, 2),
    }))
    expect(tryParse([scaleGrid()], { scaleDefinitions: many }).success).toBe(false)
  })

  it('rejects an own key that is not a scale point', () => {
    expect(
      tryParse([scaleGrid()], {
        scaleDefinitions: [{ ...likert, pointLabels: { ...pointLabels(1, 7), '99': 'no' } }],
      }).success,
    ).toBe(false)
  })

  it('rejects an own __proto__ key built with JSON.parse', () => {
    const proto = JSON.parse(
      '{"__proto__":"nope","1":"a","2":"b","3":"c","4":"d","5":"e","6":"f","7":"g"}',
    ) as Record<string, string>
    expect(Object.hasOwn(proto, '__proto__')).toBe(true)
    expect(
      tryParse([scaleGrid()], {
        scaleDefinitions: [{ ...likert, pointLabels: proto }],
      }).success,
    ).toBe(false)
  })

  it('does not count a label that exists only on the prototype', () => {
    const inherited = Object.create({ '1': 'Stolen' }) as Record<string, string>
    Object.assign(inherited, pointLabels(1, 7))
    delete inherited['1']
    expect(Object.hasOwn(inherited, '1')).toBe(false)
    expect(
      tryParse([scaleGrid()], {
        scaleDefinitions: [{ ...likert, pointLabels: inherited }],
      }).success,
    ).toBe(false)
  })

  it('rejects bad scale bounds before any point walk', () => {
    expect(scalePointCount(0, 10, 0)).toBeNull()
    expect(scalePointValues(7, 1, 1)).toBeNull()
    expect(scaleBoundsIssue(1.5, 3, 1)).toBe('scale max must be greater than min')
    expect(pointLabelIssues([], 1, 2, 1)).toEqual(['point labels must cover every point'])
    expect(ownPointLabel(null, 1)).toBeUndefined()
    expect(pointLabelIssues({ ...pointLabels(1, 2), '1': '' }, 1, 2, 1)).toContain(
      'point label must be text',
    )
    expect(pointLabelIssues({ ...pointLabels(1, 2), '1': 'x'.repeat(201) }, 1, 2, 1)).toContain(
      'point label must be text',
    )
    expect(pointLabelIssues({ ...pointLabels(1, 2), '1': 1 }, 1, 2, 1)).toContain(
      'point label must be text',
    )
    expect(
      scaleDocumentIssues({
        scaleDefinitions: [likert, likert],
        questions: [{ type: 'scale_grid', rows: [{ scaleDefinitionId: 'missing' }, {}] }],
      }),
    ).toEqual(
      expect.arrayContaining([
        'duplicate scale definition id',
        'scale row names an unknown scale definition',
      ]),
    )
  })

  it('rejects a duplicate scale row id', () => {
    expect(
      tryParse(
        [
          scaleGrid([
            { id: 'hearing', prompt: 'Hearing', scaleDefinitionId: 'likert' },
            { id: 'hearing', prompt: 'Again', scaleDefinitionId: 'likert' },
          ]),
        ],
        { scaleDefinitions: [likert] },
      ).success,
    ).toBe(false)
  })

  it('keeps a plain scale on the slider unless point labels cover every point', () => {
    const labeled = {
      id: 'mood',
      type: 'scale',
      prompt: 'Mood',
      required: true,
      sectionId: 'main',
      order: 0,
      min: 1,
      max: 7,
      step: 1,
      pointLabels: pointLabels(1, 7),
    }
    const schema = parse([labeled])
    const question = schema.questions[0]
    if (question?.type !== 'scale') throw new Error('expected scale')
    expect(scaleType.formatAnswer(question, 3)).toBe('Point 3')
    expect(scaleType.formatAnswer(question, 'x')).toBe('x')
    const gap = { ...pointLabels(1, 7) }
    delete gap['2']
    expect(tryParse([{ ...labeled, pointLabels: gap }]).success).toBe(false)
    expect(
      tryParse([
        {
          id: 'mood',
          type: 'scale',
          prompt: 'Mood',
          required: true,
          sectionId: 'main',
          order: 0,
          min: 0,
          max: 60,
          step: 1,
        },
      ]).success,
    ).toBe(true)
    expect(tryParse([{ ...labeled, pointLabels: undefined, min: 5, max: 1 }]).success).toBe(false)
  })

  it('addresses scale rows and row-grid cells, not the question id', () => {
    const schema = parse([scaleGrid(), { ...rowGrid([had, details]), order: 1 }], {
      scaleDefinitions: [likert],
    })
    const symptoms = schema.questions[0]
    const conditions = schema.questions[1]
    if (symptoms == null || conditions == null) throw new Error('missing questions')
    expect(addressablePathsFor(symptoms)).toEqual(['symptoms.hearing', 'symptoms.tinnitus'])
    expect(addressablePathsFor(symptoms)).not.toContain('symptoms')
    expect(addressablePathsFor(conditions)).toEqual([
      'conditions.tinnitus.had',
      'conditions.tinnitus.details',
    ])
    expect(scaleGridType.answerSchema(symptoms as never).safeParse(1).success).toBe(false)
    expect(scaleGridType.isEmpty(symptoms as never, undefined)).toBe(true)
    expect(scaleGridType.isEmpty(symptoms as never, 1)).toBe(false)
    expect(scaleGridType.prune(symptoms as never, 1)).toBe(1)
    expect(scaleGridType.formatAnswer(symptoms as never, null)).toBe('null')
    expect(rowGridType.answerSchema(conditions as never).safeParse('x').success).toBe(false)
    expect(rowGridType.isEmpty(conditions as never, undefined)).toBe(true)
    expect(rowGridType.prune(conditions as never, 'x')).toBe('x')
    expect(rowGridType.formatAnswer(conditions as never, 1)).toBe('1')
    expect(rowGridType.optionCodesAt(conditions as never, 'conditions.tinnitus.had')).toEqual(
      new Set(['yes', 'no']),
    )
    expect(
      rowGridType.optionCodesAt(conditions as never, 'conditions.tinnitus.details'),
    ).toBeUndefined()
    expect(
      rowGridType.optionCodesAt(conditions as never, 'conditions.tinnitus.missing'),
    ).toBeUndefined()
    expect(rowGridType.optionCodesAt(conditions as never, 'other.tinnitus.had')).toBeUndefined()
    expect(rowGridType.optionCodesAt(conditions as never, 'conditions.had')).toBeUndefined()
  })

  it('checks column rules against earlier columns in the same grid', () => {
    const schema = parse([rowGrid()])
    const question = schema.questions[0]
    if (question?.type !== 'row_grid') throw new Error('expected row grid')
    const hadColumn = question.columns[0]
    if (hadColumn?.type !== 'single_select') throw new Error('expected select')
    expect(hadColumn.options.map((option) => option.code)).toContain('yes')
    const grid = rowGrid()
    expect(
      tryParse([
        {
          ...grid,
          columns: [
            had,
            { ...details, showIf: { operator: 'equals', path: 'conditions.meds', value: 'yes' } },
            meds,
          ],
        },
      ]).success,
    ).toBe(false)
    expect(
      tryParse([
        {
          ...grid,
          columns: [
            { ...had, showIf: { operator: 'equals', path: 'conditions.had', value: 'yes' } },
            details,
            meds,
          ],
        },
      ]).success,
    ).toBe(false)
    expect(
      tryParse([
        {
          ...grid,
          columns: [
            had,
            { ...details, showIf: { operator: 'equals', path: 'conditions.absent', value: 'yes' } },
            meds,
          ],
        },
      ]).success,
    ).toBe(false)
    expect(
      tryParse([
        {
          ...grid,
          columns: [
            had,
            {
              ...details,
              showIf: { operator: 'equals', path: 'conditions.tinnitus.had', value: 'yes' },
            },
            meds,
          ],
        },
      ]).success,
    ).toBe(false)
    expect(
      tryParse([
        {
          ...grid,
          columns: [
            had,
            { ...details, showIf: { operator: 'equals', path: 'symptoms.hearing', value: 7 } },
            meds,
          ],
        },
      ]).success,
    ).toBe(false)
    const extraSegment = tryParse([
      {
        ...grid,
        columns: [
          had,
          { ...details, showIf: { operator: 'equals', path: 'conditions.had.x', value: 'yes' } },
          meds,
        ],
      },
    ])
    expect(extraSegment.success).toBe(false)
    if (!extraSegment.success) {
      expect(
        extraSegment.error.issues.some((issue) => String(issue.message).includes('earlier column')),
      ).toBe(true)
    }
    const otherQuestion = tryParse([
      {
        ...grid,
        columns: [
          had,
          { ...details, showIf: { operator: 'equals', path: 'other_q.had', value: 'yes' } },
          meds,
        ],
      },
    ])
    expect(otherQuestion.success).toBe(false)
    if (!otherQuestion.success) {
      expect(
        otherQuestion.error.issues.some((issue) =>
          String(issue.message).includes('earlier column'),
        ),
      ).toBe(true)
    }
    expect(
      tryParse([
        {
          ...grid,
          columns: [
            had,
            { ...details, showIf: { operator: 'equals', path: 'conditions.had', value: 'maybe' } },
            meds,
          ],
        },
      ]).success,
    ).toBe(false)
    expect(
      tryParse([
        {
          ...grid,
          columns: [
            had,
            {
              ...details,
              showIf: { operator: 'in', path: 'conditions.had', values: ['yes', 'maybe'] },
            },
            meds,
          ],
        },
      ]).success,
    ).toBe(false)
    expect(
      tryParse([
        {
          ...grid,
          showIf: { operator: 'equals', path: 'conditions.tinnitus.had', value: 'yes' },
        },
      ]).success,
    ).toBe(false)
    expect(
      tryParse([
        {
          ...grid,
          skip: { enabled: true, prompt: 'Skip these rows' },
          rows: [{ id: 'skip', prompt: 'Reserved' }],
        },
      ]).success,
    ).toBe(false)
    expect(tryParse([{ ...grid, skip: { enabled: true } }]).success).toBe(false)
    expect(tryParse([{ ...grid, skip: { enabled: false } }]).success).toBe(true)
    expect(
      tryParse([
        {
          ...grid,
          columns: [
            had,
            {
              ...details,
              showIf: { operator: 'equals', questionId: 'conditions.had', value: 'yes' },
            },
            meds,
          ],
        },
      ]).success,
    ).toBe(false)
    expect(
      tryParse([
        {
          ...grid,
          rows: [
            { id: 'hearing', prompt: 'Hearing' },
            { id: 'hearing', prompt: 'Again' },
          ],
        },
      ]).success,
    ).toBe(false)
    expect(
      tryParse([
        {
          ...grid,
          columns: [had, { ...details, id: 'had' }, meds],
        },
      ]).success,
    ).toBe(false)
    expect(
      tryParse([
        {
          ...grid,
          columns: [
            {
              id: 'flag',
              type: 'boolean',
              prompt: 'Flag',
              required: true,
              trueLabel: 'Yes',
              falseLabel: 'No',
            },
            {
              ...details,
              showIf: { operator: 'equals', path: 'conditions.flag', value: true },
            },
          ],
        },
      ]).success,
    ).toBe(true)
  })

  it('drops a hidden column and requires a visible one', () => {
    const hidden = parse([rowGrid([had, details], [{ id: 'tinnitus', prompt: 'Tinnitus' }])])
    const dropped = validateQuestionnaireAnswers(hidden, {
      'conditions.tinnitus.had': 'no',
      'conditions.tinnitus.details': 'secret text',
    })
    expect(dropped.ok).toBe(true)
    if (dropped.ok) expect(dropped.answers['conditions.tinnitus.details']).toBeUndefined()

    const required = parse([rowGrid([had, details], [{ id: 'other', prompt: 'Other' }])])
    const missing = validateQuestionnaireAnswers(required, { 'conditions.other.had': 'yes' })
    expect(missing.ok).toBe(false)
    if (!missing.ok) {
      expect(missing.errors).toContainEqual({
        questionId: 'conditions.other.details',
        message: 'This question is required',
      })
    }
  })

  it('hides a later scale row when the earlier row is hidden', () => {
    const schema = parse(
      [
        {
          id: 'gate',
          type: 'boolean',
          prompt: 'Show',
          required: true,
          sectionId: 'main',
          order: 0,
        },
        {
          ...scaleGrid([
            {
              id: 'a',
              prompt: 'A',
              required: true,
              scaleDefinitionId: 'likert',
              showIf: { operator: 'equals', path: 'gate', value: true },
            },
            {
              id: 'b',
              prompt: 'B',
              required: true,
              scaleDefinitionId: 'likert',
              showIf: { operator: 'equals', path: 'symptoms.a', value: 7 },
            },
          ]),
          order: 1,
        },
      ],
      { scaleDefinitions: [likert] },
    )
    const result = validateQuestionnaireAnswers(schema, {
      gate: false,
      'symptoms.a': 7,
      'symptoms.b': 7,
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.answers['symptoms.b']).toBeUndefined()
      expect(result.answers['symptoms.a']).toBeUndefined()
    }
  })

  it('stores only the skip flag when skip is true', () => {
    const schema = parse(
      [
        {
          ...scaleGrid([{ id: 'low', prompt: 'Low', required: true, scaleDefinitionId: 'likert' }]),
          id: 'mood',
          skip: { enabled: true, prompt: 'Skip this grid' },
        },
      ],
      { scaleDefinitions: [likert] },
    )
    const skipped = validateQuestionnaireAnswers(schema, { 'mood.skip': true })
    expect(skipped.ok).toBe(true)
    if (skipped.ok) expect(skipped.answers).toEqual({ 'mood.skip': true })
    const answered = validateQuestionnaireAnswers(schema, { 'mood.skip': false })
    expect(answered.ok).toBe(false)
    const bad = validateQuestionnaireAnswers(schema, {
      'mood.skip': true,
      'mood.low': 99,
    })
    expect(bad.ok).toBe(true)
    if (bad.ok) {
      expect(bad.answers).toEqual({ 'mood.skip': true })
      expect(JSON.stringify(bad.answers)).not.toContain('99')
    }
  })

  it('hides a later condition row when the earlier row is hidden', () => {
    const schema = parse([
      {
        id: 'gate',
        type: 'boolean',
        prompt: 'Show',
        required: true,
        sectionId: 'main',
        order: 0,
      },
      {
        ...rowGrid(
          [had, details],
          [
            {
              id: 'tinnitus',
              prompt: 'Tinnitus',
              showIf: { operator: 'equals', path: 'gate', value: true },
            },
            {
              id: 'other',
              prompt: 'Other',
              showIf: { operator: 'equals', path: 'conditions.tinnitus.had', value: 'yes' },
            },
          ],
        ),
        order: 1,
      },
    ])
    const hidden = validateQuestionnaireAnswers(schema, {
      gate: false,
      'conditions.tinnitus.had': 'yes',
      'conditions.tinnitus.details': 'secret',
      'conditions.other.had': 'yes',
      'conditions.other.details': 'later',
    })
    expect(hidden.ok).toBe(true)
    if (hidden.ok) {
      expect(hidden.answers['conditions.other.had']).toBeUndefined()
      expect(hidden.answers['conditions.tinnitus.had']).toBeUndefined()
    }
    const shown = validateQuestionnaireAnswers(schema, {
      gate: true,
      'conditions.tinnitus.had': 'yes',
      'conditions.tinnitus.details': 'left',
      'conditions.other.had': 'no',
    })
    expect(shown.ok).toBe(true)
    if (shown.ok) {
      expect(shown.answers['conditions.tinnitus.details']).toBe('left')
      expect(shown.answers['conditions.other.had']).toBe('no')
    }
    const skipped = parse([
      {
        ...rowGrid([had, details]),
        skip: { enabled: true, prompt: 'Skip conditions' },
      },
    ])
    const skipResult = validateQuestionnaireAnswers(skipped, { 'conditions.skip': true })
    expect(skipResult.ok).toBe(true)
    if (skipResult.ok) expect(skipResult.answers).toEqual({ 'conditions.skip': true })
    const mood = parse(
      [
        {
          ...scaleGrid([{ id: 'low', prompt: 'Low', scaleDefinitionId: 'likert' }]),
          id: 'mood',
          skip: { enabled: true, prompt: 'Skip this grid' },
        },
      ],
      { scaleDefinitions: [likert] },
    ).questions[0]
    if (mood?.type !== 'scale_grid') throw new Error('missing scale grid')
    expect(fieldChecks(mood, new Set(), []).map((check) => check.path)).toEqual([])
    const missingDefinition = fieldChecks(mood, new Set(['mood.low']), [])
    expect(missingDefinition[0]?.schema.safeParse(1).success).toBe(false)
  })

  it('rejects an unknown scale definition and a value at the grid id', () => {
    expect(
      tryParse([scaleGrid()], {
        scaleDefinitions: [{ ...likert, id: 'other' }],
      }).success,
    ).toBe(false)
    const schema = parse([scaleGrid()], { scaleDefinitions: [likert] })
    const unknown = validateQuestionnaireAnswers(schema, {
      symptoms: 4,
      'symptoms.hearing': 4,
      'symptoms.tinnitus': 4,
    })
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) {
      expect(unknown.errors).toEqual([
        { questionId: '_unknown', message: 'Unknown answer key', count: 1 },
      ])
      expect(JSON.stringify(unknown.errors)).not.toContain('symptoms')
    }
    const outOfRange = validateQuestionnaireAnswers(schema, {
      'symptoms.hearing': 99,
      'symptoms.tinnitus': 1,
    })
    expect(outOfRange.ok).toBe(false)
    if (!outOfRange.ok) expect(JSON.stringify(outOfRange.errors)).not.toContain('99')
  })

  it('omits details and medication when had is no, and stores both when had is yes', () => {
    const medsWhenYes = {
      ...meds,
      required: false,
      showIf: { operator: 'equals', path: 'conditions.had', value: 'yes' },
    }
    const schema = parse([
      rowGrid([had, details, medsWhenYes], [{ id: 'tinnitus', prompt: 'Tinnitus' }]),
    ])
    const hidden = validateQuestionnaireAnswers(schema, {
      'conditions.tinnitus.had': 'no',
      'conditions.tinnitus.details': 'secret',
      'conditions.tinnitus.meds': 'aspirin',
    })
    expect(hidden.ok).toBe(true)
    if (hidden.ok) {
      expect(hidden.answers['conditions.tinnitus.details']).toBeUndefined()
      expect(hidden.answers['conditions.tinnitus.meds']).toBeUndefined()
    }
    const shown = validateQuestionnaireAnswers(schema, {
      'conditions.tinnitus.had': 'yes',
      'conditions.tinnitus.details': 'left',
      'conditions.tinnitus.meds': 'aspirin',
    })
    expect(shown.ok).toBe(true)
    if (shown.ok) {
      expect(shown.answers['conditions.tinnitus.details']).toBe('left')
      expect(shown.answers['conditions.tinnitus.meds']).toBe('aspirin')
    }
  })

  it('requires one answered cell on a required row grid whose columns are optional', () => {
    const schema = parse([
      {
        ...rowGrid(
          [
            { id: 'note', type: 'free_text', prompt: 'Note', required: false, multiline: false },
            {
              id: 'meds',
              type: 'free_text',
              prompt: 'Medications',
              required: false,
              multiline: false,
            },
          ],
          [{ id: 'tinnitus', prompt: 'Tinnitus' }],
        ),
        required: true,
        skip: { enabled: true, prompt: 'Skip conditions' },
      },
    ])
    const empty = validateQuestionnaireAnswers(schema, {})
    expect(empty.ok).toBe(false)
    if (!empty.ok) {
      expect(empty.errors).toContainEqual({
        questionId: 'conditions.tinnitus.note',
        message: 'This question is required',
      })
    }
    const answered = validateQuestionnaireAnswers(schema, { 'conditions.tinnitus.meds': 'aspirin' })
    expect(answered.ok).toBe(true)
    const skipped = validateQuestionnaireAnswers(schema, { 'conditions.skip': true })
    expect(skipped.ok).toBe(true)
    if (skipped.ok) expect(skipped.answers).toEqual({ 'conditions.skip': true })
  })

  it('requires every visible scale row when the grid is required, and skip waives that', () => {
    const schema = parse(
      [
        {
          ...scaleGrid([
            { id: 'hearing', prompt: 'Hearing', required: false, scaleDefinitionId: 'likert' },
          ]),
          required: true,
          skip: { enabled: true, prompt: 'Skip symptoms' },
        },
      ],
      { scaleDefinitions: [likert] },
    )
    const missing = validateQuestionnaireAnswers(schema, {})
    expect(missing.ok).toBe(false)
    if (!missing.ok) {
      expect(missing.errors).toContainEqual({
        questionId: 'symptoms.hearing',
        message: 'This question is required',
      })
    }
    const skipped = validateQuestionnaireAnswers(schema, { 'symptoms.skip': true })
    expect(skipped.ok).toBe(true)
  })

  it('parses and stores a one-column row grid', () => {
    const schema = parse([
      rowGrid(
        [{ id: 'note', type: 'free_text', prompt: 'Note', required: true, multiline: false }],
        [{ id: 'tinnitus', prompt: 'Tinnitus' }],
      ),
    ])
    const stored = validateQuestionnaireAnswers(schema, { 'conditions.tinnitus.note': 'ringing' })
    expect(stored.ok).toBe(true)
    if (stored.ok) expect(stored.answers['conditions.tinnitus.note']).toBe('ringing')
  })

  it('keeps a not_equals row hidden when the earlier answer is absent', () => {
    const schema = parse(
      [
        {
          id: 'gate',
          type: 'boolean',
          prompt: 'Show',
          required: true,
          sectionId: 'main',
          order: 0,
        },
        {
          ...scaleGrid([
            {
              id: 'a',
              prompt: 'A',
              scaleDefinitionId: 'likert',
              showIf: { operator: 'equals', path: 'gate', value: true },
            },
            {
              id: 'b',
              prompt: 'B',
              scaleDefinitionId: 'likert',
              showIf: { operator: 'not_equals', path: 'symptoms.a', value: 1 },
            },
          ]),
          order: 1,
        },
      ],
      { scaleDefinitions: [likert] },
    )
    const hidden = validateQuestionnaireAnswers(schema, { gate: false, 'symptoms.b': 7 })
    expect(hidden.ok).toBe(true)
    if (hidden.ok) expect(hidden.answers['symptoms.b']).toBeUndefined()

    const column = parse([
      {
        ...rowGrid(
          [
            { ...had, required: false },
            {
              ...details,
              required: false,
              showIf: { operator: 'not_equals', path: 'conditions.had', value: 'no' },
            },
          ],
          [{ id: 'tinnitus', prompt: 'Tinnitus' }],
        ),
        required: false,
      },
    ])
    const absent = validateQuestionnaireAnswers(column, { 'conditions.tinnitus.details': 'left' })
    expect(absent.ok).toBe(true)
    if (absent.ok) expect(absent.answers['conditions.tinnitus.details']).toBeUndefined()
  })
})
