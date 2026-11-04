import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  ANSWER_TOO_LONG_CODE,
  ANSWER_TOO_LONG_MESSAGE,
  DUPLICATE_OPTION_CODE,
  DUPLICATE_OPTION_MESSAGE,
  answerMessageForCode,
} from '../answerIssue.js'
import * as freeTextType from '../itemTypes/freeText.js'
import * as multiSelectType from '../itemTypes/multiSelect.js'
import { questionnaireSchema, validateQuestionnaireAnswers } from '../../questionnaires.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SELECTOR = path.resolve(HERE, '../../questionnaires.ts')
const MULTI = path.resolve(HERE, '../itemTypes/multiSelect.ts')
const FREE = path.resolve(HERE, '../itemTypes/freeText.ts')

const base = {
  id: 'q_item',
  prompt: 'Prompt',
  required: true,
  sectionId: 'main',
  order: 0,
}

function issueCode(result: {
  success: false
  error: { issues: readonly unknown[] }
}): string | undefined {
  for (const issue of result.error.issues) {
    if (issue == null || typeof issue !== 'object' || !('params' in issue)) continue
    const params = issue.params
    if (params == null || typeof params !== 'object' || !('code' in params)) continue
    return typeof params.code === 'string' ? params.code : undefined
  }
  return undefined
}

describe('answer issue codes stay aligned with the selector', () => {
  it('item types emit the shared code and the selector returns that code’s message', () => {
    const multi = multiSelectType.definitionSchema.parse({
      ...base,
      type: 'multi_select',
      options: [
        { code: 'often', label: 'Often' },
        { code: 'rare', label: 'Rare' },
      ],
    })
    const duplicate = multiSelectType.answerSchema(multi).safeParse(['often', 'often'])
    expect(duplicate.success).toBe(false)
    if (!duplicate.success) {
      expect(issueCode(duplicate)).toBe(DUPLICATE_OPTION_CODE)
      expect(
        duplicate.error.issues.some((issue) => issue.message === DUPLICATE_OPTION_MESSAGE),
      ).toBe(true)
    }

    const text = freeTextType.definitionSchema.parse({ ...base, type: 'free_text' })
    const tooLong = freeTextType.answerSchema(text).safeParse('x'.repeat(4001))
    expect(tooLong.success).toBe(false)
    if (!tooLong.success) {
      expect(issueCode(tooLong)).toBe(ANSWER_TOO_LONG_CODE)
      expect(tooLong.error.issues.some((issue) => issue.message === ANSWER_TOO_LONG_MESSAGE)).toBe(
        true,
      )
    }

    const multiSubmit = validateQuestionnaireAnswers(
      questionnaireSchema.parse({
        schemaVersion: 1,
        sections: [{ id: 'main', title: 'Main', order: 0 }],
        questions: [multi],
      }),
      { q_item: ['often', 'often'] },
    )
    expect(multiSubmit.ok).toBe(false)
    if (!multiSubmit.ok) {
      expect(multiSubmit.errors[0]?.message).toBe(answerMessageForCode(DUPLICATE_OPTION_CODE))
    }

    const textQuestion = freeTextType.definitionSchema.parse({
      ...base,
      id: 'note',
      type: 'free_text',
      required: true,
    })
    const textSubmit = validateQuestionnaireAnswers(
      questionnaireSchema.parse({
        schemaVersion: 1,
        sections: [{ id: 'main', title: 'Main', order: 0 }],
        questions: [textQuestion],
      }),
      { note: 'x'.repeat(4001) },
    )
    expect(textSubmit.ok).toBe(false)
    if (!textSubmit.ok) {
      expect(textSubmit.errors[0]?.message).toBe(answerMessageForCode(ANSWER_TOO_LONG_CODE))
    }
  })

  it('fails when the selector or an item type stops using the shared code', () => {
    const selector = readFileSync(SELECTOR, 'utf8')
    const multi = readFileSync(MULTI, 'utf8')
    const free = readFileSync(FREE, 'utf8')
    for (const message of [DUPLICATE_OPTION_MESSAGE, ANSWER_TOO_LONG_MESSAGE]) {
      expect(selector).not.toContain(message)
      expect(multi).not.toContain(`'${message}'`)
      expect(free).not.toContain(`'${message}'`)
    }
    expect(selector).toContain('answerMessageForCode')
    expect(multi).toContain('DUPLICATE_OPTION_CODE')
    expect(multi).toContain('DUPLICATE_OPTION_MESSAGE')
    expect(free).toContain('ANSWER_TOO_LONG_CODE')
    expect(free).toContain('ANSWER_TOO_LONG_MESSAGE')
  })
})
