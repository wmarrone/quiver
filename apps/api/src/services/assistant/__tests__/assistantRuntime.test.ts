import { describe, expect, it } from 'vitest'
import { CognitoAccessTokenVerifier } from '../../cognito/CognitoAccessTokenVerifier'
import { CognitoIdTokenVerifier } from '../../cognito/tokenVerifier'
import { auditWriterFromRequest, createAssistantRuntime } from '../assistantRuntime'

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

  it('uses a placeholder client id when the assistant client is unset after boot', () => {
    process.env.AWS_REGION = 'us-east-2'
    process.env.COGNITO_USER_POOL_ID = 'us-east-2_test'
    delete process.env.COGNITO_ASSISTANT_APP_CLIENT_ID
    const runtime = createAssistantRuntime({
      dataSource: {} as never,
      encryptedFields: {} as never,
      platformSettings: {} as never,
      credentials: null,
    })
    expect(runtime.credentials.clientId).toBe('assistant-client-unset')
    expect(runtime.credentials.clientSecret).toBeNull()
  })

  it('skips the audit row when the request has no writer', async () => {
    const writer = auditWriterFromRequest({ audit: null } as never)
    await expect(
      writer.record({
        action: 'assistant.disconnect',
        resourceId: 1,
        actorUserId: 2,
        actorOrgId: 3,
        details: { authMethod: 'oauth_bearer_assistant' },
      }),
    ).resolves.toBeUndefined()
  })
})
