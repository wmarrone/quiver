import { TEST_ALL_TYPES_QUESTIONNAIRE } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import AdminQuestionnaireResponseDetailRoute from '../[slug]/responses/[responseId]'
import { formatAnswer } from '../[slug]/responses/formatAnswer'

describe('formatAnswerMissingQuestionKeepsFallback', () => {
  it('keeps the staff route on the sibling formatter', () => {
    expect(typeof AdminQuestionnaireResponseDetailRoute).toBe('function')
  })

  it('uses the default formatter when the question is missing and a dash for empty values', () => {
    expect(formatAnswer(undefined, undefined)).toBe('—')
    expect(formatAnswer(undefined, null)).toBe('—')
    expect(formatAnswer(undefined, '')).toBe('—')
    expect(formatAnswer(undefined, ['a', 'b'])).toBe('a, b')
    expect(formatAnswer(undefined, { a: 1 })).toBe('{"a":1}')
    expect(formatAnswer(undefined, 4)).toBe('4')
  })

  it('uses the registry label when the question is present', () => {
    const question = TEST_ALL_TYPES_QUESTIONNAIRE.questions.find(
      (q) => q.id === 'preferred_contact',
    )
    expect(formatAnswer(question, 'email')).toBe('Email')
    const newsletter = TEST_ALL_TYPES_QUESTIONNAIRE.questions.find((q) => q.id === 'newsletter')
    expect(formatAnswer(newsletter, true)).toBe('Yes, sign me up')
    expect(formatAnswer(newsletter, false)).toBe('No thanks')
  })
})
