import { TEST_ALL_TYPES_QUESTIONNAIRE } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { formatStaffAnswer } from '../[slug]/responses/formatAnswer'

describe('formatAnswerMissingQuestionKeepsFallback', () => {
  it('uses the default formatter when the question is missing and a dash for empty values', () => {
    expect(formatStaffAnswer(undefined, undefined)).toBe('—')
    expect(formatStaffAnswer(undefined, null)).toBe('—')
    expect(formatStaffAnswer(undefined, '')).toBe('—')
    expect(formatStaffAnswer(undefined, ['a', 'b'])).toBe('a, b')
    expect(formatStaffAnswer(undefined, { a: 1 })).toBe('{"a":1}')
    expect(formatStaffAnswer(undefined, 4)).toBe('4')
  })

  it('uses the registry label when the question is present', () => {
    const question = TEST_ALL_TYPES_QUESTIONNAIRE.questions.find(
      (q) => q.id === 'preferred_contact',
    )
    expect(formatStaffAnswer(question, 'email')).toBe('Email')
    const newsletter = TEST_ALL_TYPES_QUESTIONNAIRE.questions.find((q) => q.id === 'newsletter')
    expect(formatStaffAnswer(newsletter, true)).toBe('Yes, sign me up')
    expect(formatStaffAnswer(newsletter, false)).toBe('No thanks')
  })
})
