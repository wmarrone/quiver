/** Stable codes for answer checks the submit selector must recognize. */
export const DUPLICATE_OPTION_CODE = 'duplicate_option'
export const DUPLICATE_OPTION_MESSAGE = 'Duplicate option'

export const ANSWER_TOO_LONG_CODE = 'answer_too_long'
export const ANSWER_TOO_LONG_MESSAGE = 'Answer is too long'

const ANSWER_ISSUE_MESSAGE_BY_CODE: Record<string, string> = {
  [DUPLICATE_OPTION_CODE]: DUPLICATE_OPTION_MESSAGE,
  [ANSWER_TOO_LONG_CODE]: ANSWER_TOO_LONG_MESSAGE,
}

export function answerMessageForCode(code: string): string | undefined {
  return ANSWER_ISSUE_MESSAGE_BY_CODE[code]
}
