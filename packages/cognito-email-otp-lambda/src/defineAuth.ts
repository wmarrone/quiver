import type { DefineAuthChallengeTriggerHandler } from 'aws-lambda'

const MAX_FAILED_ATTEMPTS = 5

/**
 * Cognito DefineAuthChallenge — single CUSTOM_CHALLENGE then issue tokens.
 */
export const handler: DefineAuthChallengeTriggerHandler = async (event) => {
  const session = event.request.session ?? []

  if (session.length === 0) {
    event.response.issueTokens = false
    event.response.failAuthentication = false
    event.response.challengeName = 'CUSTOM_CHALLENGE'
    return event
  }

  const last = session[session.length - 1]
  if (last.challengeName === 'CUSTOM_CHALLENGE' && last.challengeResult === true) {
    event.response.issueTokens = true
    event.response.failAuthentication = false
    return event
  }

  if (session.length >= MAX_FAILED_ATTEMPTS) {
    event.response.issueTokens = false
    event.response.failAuthentication = true
    return event
  }

  event.response.issueTokens = false
  event.response.failAuthentication = false
  event.response.challengeName = 'CUSTOM_CHALLENGE'
  return event
}
