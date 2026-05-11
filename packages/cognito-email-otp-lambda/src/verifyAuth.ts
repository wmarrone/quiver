import { timingSafeEqual } from 'node:crypto'
import type { VerifyAuthChallengeResponseTriggerHandler } from 'aws-lambda'

function normalizeAnswer(raw: string): string {
  return raw.replace(/\s+/g, '').replace(/-/g, '')
}

/**
 * Cognito VerifyAuthChallengeResponse — constant-time compare.
 */
export const handler: VerifyAuthChallengeResponseTriggerHandler = async (event) => {
  const expected = (event.request.privateChallengeParameters?.answer as string | undefined) ?? ''
  const given = normalizeAnswer((event.request.challengeAnswer as string | undefined) ?? '')

  const expBuf = Buffer.from(expected, 'utf8')
  const givenBuf = Buffer.from(given, 'utf8')
  const ok =
    expBuf.length > 0 && expBuf.length === givenBuf.length && timingSafeEqual(expBuf, givenBuf)

  event.response.answerCorrect = ok
  return event
}
