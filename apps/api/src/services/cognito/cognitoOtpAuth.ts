import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
  type InitiateAuthCommandOutput,
  RespondToAuthChallengeCommand,
  type RespondToAuthChallengeCommandOutput,
} from '@aws-sdk/client-cognito-identity-provider'
import { getAwsRegion } from '../../config/env'
import { cognitoSecretHash } from '../auth/cognitoSecretHash'

export type CognitoAppClientCreds = { clientId: string; clientSecret: string | null }

function secretHashParams(username: string, cred: CognitoAppClientCreds): Record<string, string> {
  if (cred.clientSecret == null || cred.clientSecret.length === 0) {
    return {}
  }
  return { SECRET_HASH: cognitoSecretHash(username, cred.clientId, cred.clientSecret) }
}

/**
 * Starts Cognito custom authentication for the pool (email OTP challenge).
 */
export async function initiateCustomAuthEmailOtp(
  cred: CognitoAppClientCreds,
  email: string,
  clientMetadata?: Record<string, string>,
): Promise<InitiateAuthCommandOutput> {
  const username = email.trim()
  const c = new CognitoIdentityProviderClient({ region: getAwsRegion() })
  return await c.send(
    new InitiateAuthCommand({
      ClientId: cred.clientId,
      AuthFlow: 'CUSTOM_AUTH',
      AuthParameters: {
        USERNAME: username,
        ...secretHashParams(username, cred),
      },
      ClientMetadata: clientMetadata,
    }),
  )
}

/**
 * Submits the OTP answer for the in-flight custom auth session.
 */
export async function respondCustomAuthOtp(
  cred: CognitoAppClientCreds,
  p: {
    session: string
    email: string
    answer: string
  },
): Promise<RespondToAuthChallengeCommandOutput> {
  const username = p.email.trim()
  const c = new CognitoIdentityProviderClient({ region: getAwsRegion() })
  return await c.send(
    new RespondToAuthChallengeCommand({
      ClientId: cred.clientId,
      ChallengeName: 'CUSTOM_CHALLENGE',
      Session: p.session,
      ChallengeResponses: {
        USERNAME: username,
        ANSWER: p.answer.trim(),
        ...secretHashParams(username, cred),
      },
    }),
  )
}

export function extractTokensFromAuthResult(out: {
  AuthenticationResult?: { IdToken?: string; AccessToken?: string; RefreshToken?: string } | null
}): { idToken: string; accessToken: string; refreshToken: string } | null {
  const ar = out.AuthenticationResult
  if (ar?.IdToken == null || ar.AccessToken == null || ar.RefreshToken == null) {
    return null
  }
  return { idToken: ar.IdToken, accessToken: ar.AccessToken, refreshToken: ar.RefreshToken }
}
