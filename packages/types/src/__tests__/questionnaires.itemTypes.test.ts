import { describe, expect, it } from 'vitest'
import { TEST_ALL_TYPES_QUESTIONNAIRE } from '../fixtures/testAllTypesQuestionnaire.js'
import { formatAnswer, questionnaireSchema, type Question } from '../schemas/questionnaires.js'
import { formatDefaultAnswer } from '../schemas/questionnaires/itemTypes/formatDefaultAnswer.js'
import { itemTypeRegistry } from '../schemas/questionnaires/itemTypes/registry.js'
import { isAnswerValueEmpty } from '../schemas/questionnaires/itemTypes/isAnswerValueEmpty.js'
import * as booleanType from '../schemas/questionnaires/itemTypes/boolean.js'
import * as dateType from '../schemas/questionnaires/itemTypes/date.js'
import * as freeTextType from '../schemas/questionnaires/itemTypes/freeText.js'
import * as multiSelectType from '../schemas/questionnaires/itemTypes/multiSelect.js'
import * as numericType from '../schemas/questionnaires/itemTypes/numeric.js'
import * as scaleType from '../schemas/questionnaires/itemTypes/scale.js'
import * as singleSelectType from '../schemas/questionnaires/itemTypes/singleSelect.js'

const parsed = questionnaireSchema.parse(TEST_ALL_TYPES_QUESTIONNAIRE)

function fixtureQuestion(id: string): Question {
  const found = parsed.questions.find((q) => q.id === id)
  if (found == null) throw new Error(`missing ${id}`)
  return found
}

const base = {
  id: 'q_item',
  prompt: 'Prompt',
  sectionId: 'main',
  order: 0,
}

describe('formatDefaultAnswer', () => {
  it('joins arrays, stringifies objects, and stringifies every other value', () => {
    expect(formatDefaultAnswer(['a', 'b'])).toBe('a, b')
    expect(formatDefaultAnswer({ a: 1 })).toBe('{"a":1}')
    expect(formatDefaultAnswer(null)).toBe('null')
    expect(formatDefaultAnswer('hello')).toBe('hello')
    expect(formatDefaultAnswer(0)).toBe('0')
    expect(formatDefaultAnswer(false)).toBe('false')
    expect(formatDefaultAnswer(undefined)).toBe('undefined')
  })
})

describe('isAnswerValueEmpty', () => {
  it('treats only undefined, null, trim-empty strings, and empty arrays as empty', () => {
    expect(isAnswerValueEmpty(undefined)).toBe(true)
    expect(isAnswerValueEmpty(null)).toBe(true)
    expect(isAnswerValueEmpty('   ')).toBe(true)
    expect(isAnswerValueEmpty('x')).toBe(false)
    expect(isAnswerValueEmpty([])).toBe(true)
    expect(isAnswerValueEmpty(['a'])).toBe(false)
    expect(isAnswerValueEmpty(false)).toBe(false)
    expect(isAnswerValueEmpty(0)).toBe(false)
    expect(isAnswerValueEmpty({ a: 1 })).toBe(false)
  })
})

describe('pruneReturnsTheSameAnswer', () => {
  const modules = [
    [
      'single_select',
      singleSelectType,
      singleSelectType.definitionSchema.parse({
        ...base,
        type: 'single_select',
        options: [{ code: 'a', label: 'A' }],
      }),
    ],
    [
      'multi_select',
      multiSelectType,
      multiSelectType.definitionSchema.parse({
        ...base,
        type: 'multi_select',
        options: [{ code: 'a', label: 'A' }],
      }),
    ],
    [
      'free_text',
      freeTextType,
      freeTextType.definitionSchema.parse({ ...base, type: 'free_text' }),
    ],
    ['numeric', numericType, numericType.definitionSchema.parse({ ...base, type: 'numeric' })],
    [
      'scale',
      scaleType,
      scaleType.definitionSchema.parse({ ...base, type: 'scale', min: 0, max: 5 }),
    ],
    ['date', dateType, dateType.definitionSchema.parse({ ...base, type: 'date' })],
    ['boolean', booleanType, booleanType.definitionSchema.parse({ ...base, type: 'boolean' })],
  ] as const

  it.each(modules)('%s returns the same answer reference', (_name, mod, def) => {
    const answer = { keep: true }
    expect(mod.prune(def as never, answer)).toBe(answer)
    expect(mod.isEmpty(def as never, '   ')).toBe(true)
    expect(mod.isEmpty(def as never, false)).toBe(false)
  })
})

describe('answerSchema branches', () => {
  it('accepts a known single-select code and rejects an unknown one', () => {
    const single = singleSelectType.definitionSchema.parse({
      ...base,
      type: 'single_select',
      options: [{ code: 'a', label: 'A' }],
    })
    expect(singleSelectType.answerSchema(single).safeParse('a').success).toBe(true)
    expect(singleSelectType.answerSchema(single).safeParse('z').success).toBe(false)
    expect(singleSelectType.optionCodes(single).has('a')).toBe(true)
  })

  it('applies multi-select min and max only when they are set', () => {
    const multiOpen = multiSelectType.definitionSchema.parse({
      ...base,
      type: 'multi_select',
      options: [{ code: 'a', label: 'A' }],
    })
    expect(multiSelectType.answerSchema(multiOpen).safeParse(['a']).success).toBe(true)
    const multiLimited = multiSelectType.definitionSchema.parse({
      ...base,
      id: 'q_multi',
      type: 'multi_select',
      options: [
        { code: 'a', label: 'A' },
        { code: 'b', label: 'B' },
      ],
      minSelections: 1,
      maxSelections: 1,
    })
    expect(multiSelectType.answerSchema(multiLimited).safeParse([]).success).toBe(false)
    expect(multiSelectType.answerSchema(multiLimited).safeParse(['a', 'b']).success).toBe(false)
    expect(multiSelectType.answerSchema(multiLimited).safeParse(['a']).success).toBe(true)
  })
})

describe('answerSchema branches', () => {
  it('applies free-text max length only when it is set', () => {
    const textOpen = freeTextType.definitionSchema.parse({ ...base, type: 'free_text' })
    expect(freeTextType.answerSchema(textOpen).safeParse('hello').success).toBe(true)
    const textLimited = freeTextType.definitionSchema.parse({
      ...base,
      id: 'q_text',
      type: 'free_text',
      maxLength: 2,
    })
    expect(freeTextType.answerSchema(textLimited).safeParse('abcd').success).toBe(false)
  })

  it('applies numeric min, max, and integerOnly only when they are set', () => {
    const numberOpen = numericType.definitionSchema.parse({ ...base, type: 'numeric' })
    expect(numericType.answerSchema(numberOpen).safeParse(1.5).success).toBe(true)
    const numberLimited = numericType.definitionSchema.parse({
      ...base,
      id: 'q_num',
      type: 'numeric',
      min: 0,
      max: 2,
      integerOnly: true,
    })
    expect(numericType.answerSchema(numberLimited).safeParse(-1).success).toBe(false)
    expect(numericType.answerSchema(numberLimited).safeParse(3).success).toBe(false)
    expect(numericType.answerSchema(numberLimited).safeParse(1.5).success).toBe(false)
    expect(numericType.answerSchema(numberLimited).safeParse(1).success).toBe(true)
  })
})

describe('answerSchema branches', () => {
  it('checks scale step alignment only when step is greater than 1', () => {
    const scaleStep = scaleType.definitionSchema.parse({
      ...base,
      type: 'scale',
      min: 0,
      max: 4,
      step: 2,
    })
    expect(scaleType.answerSchema(scaleStep).safeParse(2).success).toBe(true)
    expect(scaleType.answerSchema(scaleStep).safeParse(1).success).toBe(false)
    const scaleOne = scaleType.definitionSchema.parse({
      ...base,
      id: 'q_scale',
      type: 'scale',
      min: 1,
      max: 3,
      step: 1,
    })
    expect(scaleType.answerSchema(scaleOne).safeParse(2).success).toBe(true)
  })

  it('checks date bounds only when minDate or maxDate is set', () => {
    const dateOpen = dateType.definitionSchema.parse({ ...base, type: 'date' })
    expect(dateType.answerSchema(dateOpen).safeParse('2024-01-01').success).toBe(true)
    const dateBounded = dateType.definitionSchema.parse({
      ...base,
      id: 'q_date',
      type: 'date',
      minDate: '2024-01-01',
      maxDate: '2024-12-31',
    })
    expect(dateType.answerSchema(dateBounded).safeParse('2023-12-31').success).toBe(false)
    expect(dateType.answerSchema(dateBounded).safeParse('2025-01-01').success).toBe(false)
    expect(dateType.answerSchema(dateBounded).safeParse('2024-06-01').success).toBe(true)
  })

  it('accepts a boolean and rejects a string', () => {
    const yesNo = booleanType.definitionSchema.parse({ ...base, type: 'boolean' })
    expect(booleanType.answerSchema(yesNo).safeParse(true).success).toBe(true)
    expect(booleanType.answerSchema(yesNo).safeParse('yes').success).toBe(false)
  })
})

describe('formatAnswer goldens', () => {
  const objectValue = { a: 1 }

  it('formatAnswerSingleSelect', () => {
    const def = fixtureQuestion('preferred_contact')
    expect(formatAnswer(def, 'email')).toBe('Email')
    expect(formatAnswer(def, ['email', 'phone'])).toBe('Email, Phone')
    expect(formatAnswer(def, ['email', 'fax'])).toBe('Email, fax')
    expect(formatAnswer(def, [])).toBe('—')
    const same = { keep: true }
    expect(itemTypeRegistry[def.type].prune(def, same)).toBe(same)
    expect(formatAnswer(def, 'fax')).toBe('fax')
    expect(formatAnswer(def, objectValue)).toBe('[object Object]')
  })

  it('formatAnswerMultiSelect', () => {
    const def = fixtureQuestion('interests')
    expect(formatAnswer(def, 'hearing')).toBe('Hearing health')
    expect(formatAnswer(def, ['hearing', 'balance'])).toBe('Hearing health, Balance')
    expect(formatAnswer(def, [])).toBe('—')
    expect(formatAnswer(def, ['missing'])).toBe('missing')
    expect(formatAnswer(def, objectValue)).toBe('[object Object]')
  })

  it('formatAnswerFreeText', () => {
    const def = fixtureQuestion('comments')
    expect(formatAnswer(def, 'hello')).toBe('hello')
    expect(formatAnswer(def, ['a', 'b'])).toBe('a, b')
    expect(formatAnswer(def, objectValue)).toBe('{"a":1}')
  })

  it('formatAnswerNumeric', () => {
    const def = fixtureQuestion('years_experience')
    expect(formatAnswer(def, 10)).toBe('10')
    expect(formatAnswer(def, [1, 2])).toBe('1, 2')
    expect(formatAnswer(def, objectValue)).toBe('{"a":1}')
  })

  it('formatAnswerScale', () => {
    const def = fixtureQuestion('satisfaction')
    expect(formatAnswer(def, 4)).toBe('4')
    expect(formatAnswer(def, [1, 2])).toBe('1, 2')
    expect(formatAnswer(def, objectValue)).toBe('{"a":1}')
  })

  it('formatAnswerDate', () => {
    const def = fixtureQuestion('start_date')
    expect(formatAnswer(def, '2024-06-01')).toBe('2024-06-01')
    expect(formatAnswer(def, ['2024-01-01', '2024-02-01'])).toBe('2024-01-01, 2024-02-01')
    expect(formatAnswer(def, objectValue)).toBe('{"a":1}')
  })

  it('formatAnswerBoolean', () => {
    const def = fixtureQuestion('newsletter')
    expect(formatAnswer(def, true)).toBe('Yes, sign me up')
    expect(formatAnswer(def, false)).toBe('No thanks')
    expect(formatAnswer(def, ['a', 'b'])).toBe('a, b')
    expect(formatAnswer(def, objectValue)).toBe('{"a":1}')
  })
})

describe('multiSelect answerSchema', () => {
  const def = multiSelectType.definitionSchema.parse({
    ...base,
    type: 'multi_select',
    options: [
      { code: 'often', label: 'Often' },
      { code: 'rare', label: 'Rare' },
    ],
  })

  it('rejects a repeated code and an array longer than the option list', () => {
    const schema = multiSelectType.answerSchema(def)
    const duplicate = schema.safeParse(['often', 'often'])
    expect(duplicate.success).toBe(false)
    if (!duplicate.success) {
      expect(duplicate.error.issues.some((issue) => issue.message === 'Duplicate option')).toBe(
        true,
      )
    }
    const tooLong = schema.safeParse(['often', 'rare', 'often'])
    expect(tooLong.success).toBe(false)
    if (!tooLong.success) {
      expect(tooLong.error.issues.some((issue) => issue.message === 'Invalid answer')).toBe(true)
    }
    expect(schema.safeParse(['often', 'rare']).success).toBe(true)
  })
})
