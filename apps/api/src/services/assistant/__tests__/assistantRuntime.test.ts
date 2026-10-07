import { describe, expect, it } from 'vitest'
import { CognitoAccessTokenVerifier } from '../../cognito/CognitoAccessTokenVerifier'
import { CognitoIdTokenVerifier } from '../../cognito/tokenVerifier'
import { createAssistantRuntime } from '../assistantRuntime'

describe('createAssistantRuntime', () => {
  it('builds pool verifiers when the test overrides are absent', () => {
    process.env.AWS_REGION = 'us-east-2'
    process.env.COGNITO_USER_POOL_ID = 'us-east-2_test'
    process.env.COGNITO_ASSISTANT_APP_CLIENT_ID = 'assistant-from-env'
    const runtime = createAssistantRuntime({
      dataSource: {} as never,
      encryptedFields: {} as never,
      platformSettings: {} as never,
      credentials: null,
    })
    expect(runtime.credentials.clientId).toBe('assistant-from-env')
    expect(runtime.accessVerifier).toBeInstanceOf(CognitoAccessTokenVerifier)
    expect(runtime.idVerifier).toBeInstanceOf(CognitoIdTokenVerifier)
  })
})
