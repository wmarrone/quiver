import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CognitoRevokeError, revokeRefreshToken } from '../tokenExchange'

const BASE = 'https://login.example.test'

type Sent = { url: string; headers: Record<string, string>; body: URLSearchParams }

function stubFetch(status: number, body = ''): Sent[] {
  const sent: Sent[] = []
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    sent.push({
      url: url.toString(),
      headers: init.headers as Record<string, string>,
      body: new URLSearchParams(String(init.body)),
    })
    return new Response(body, { status })
  })
  return sent
}

describe('revokeRefreshToken', () => {
  const previous = process.env.COGNITO_OAUTH_BASE_URL

  beforeEach(() => {
    process.env.COGNITO_OAUTH_BASE_URL = BASE
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    if (previous == null) delete process.env.COGNITO_OAUTH_BASE_URL
    else process.env.COGNITO_OAUTH_BASE_URL = previous
  })

  it('authenticates a client with a secret by HTTP Basic, never in the form body', async () => {
    const sent = stubFetch(200)
    await revokeRefreshToken('refresh-1', { clientId: 'client-a', clientSecret: 's3cret' })
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe(`${BASE}/oauth2/revoke`)
    expect(sent[0].headers.Authorization).toBe(
      `Basic ${Buffer.from('client-a:s3cret').toString('base64')}`,
    )
    expect(sent[0].body.get('token')).toBe('refresh-1')
    expect(sent[0].body.has('client_secret')).toBe(false)
    expect(sent[0].body.has('client_id')).toBe(false)
  })

  it('sends client_id in the body for a public client', async () => {
    const sent = stubFetch(200)
    await revokeRefreshToken('refresh-2', { clientId: 'client-b', clientSecret: null })
    expect(sent[0].headers.Authorization).toBeUndefined()
    expect(sent[0].body.get('client_id')).toBe('client-b')
  })

  it('throws a typed error carrying the status and OAuth error code', async () => {
    stubFetch(401, JSON.stringify({ error: 'invalid_client', error_description: 'nope' }))
    const err = await revokeRefreshToken('refresh-3', {
      clientId: 'client-a',
      clientSecret: 's3cret',
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(CognitoRevokeError)
    expect(err).toMatchObject({ status: 401, code: 'invalid_client' })
    expect(String((err as Error).message)).not.toContain('refresh-3')
  })

  it('reports a null code when Cognito sends no JSON error', async () => {
    stubFetch(503, '<html>unavailable</html>')
    await expect(
      revokeRefreshToken('refresh-4', { clientId: 'client-a', clientSecret: 's3cret' }),
    ).rejects.toMatchObject({ status: 503, code: null })
  })
})
