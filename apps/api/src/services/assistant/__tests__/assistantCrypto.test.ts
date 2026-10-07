import { describe, expect, it } from 'vitest'
import {
  connectCsrfToken,
  decodeGrantSecret,
  encodeGrantSecret,
  htmlEscape,
  verifyConnectCsrf,
} from '../assistantCrypto'

const SECRET = 'session-secret-session-secret-session'
const USER = 7
const SESSION = 'sid-aaa.bbb'
const NOW = 1_700_000_000_000

describe('grant secret envelope', () => {
  it('round-trips a legacy envelope and accepts a raw refresh', () => {
    const encoded = encodeGrantSecret({ cognitoRefresh: 'cog', connectorRefresh: 'opaque' })
    expect(decodeGrantSecret(encoded)).toEqual({
      cognitoRefresh: 'cog',
      connectorRefresh: 'opaque',
    })
    expect(decodeGrantSecret('{"cognitoRefresh":"cog"}')).toEqual({
      cognitoRefresh: 'cog',
      connectorRefresh: null,
    })
    expect(decodeGrantSecret('{"nope":1}')).toEqual({
      cognitoRefresh: '{"nope":1}',
      connectorRefresh: null,
    })
    expect(decodeGrantSecret('{')).toEqual({ cognitoRefresh: '{', connectorRefresh: null })
    expect(decodeGrantSecret('raw-refresh')).toEqual({
      cognitoRefresh: 'raw-refresh',
      connectorRefresh: null,
    })
  })

  it('escapes HTML', () => {
    expect(htmlEscape(`a&b<c>d"e'f`)).toBe('a&amp;b&lt;c&gt;d&quot;e&#39;f')
  })
})

describe('connect CSRF', () => {
  it('accepts a token bound to the user and session', () => {
    const token = connectCsrfToken(SECRET, USER, SESSION, NOW + 60_000)
    expect(verifyConnectCsrf(SECRET, USER, SESSION, token, NOW)).toBe(true)
  })

  it('rejects the wrong user, the wrong session, expiry, and a tampered mac', () => {
    const token = connectCsrfToken(SECRET, USER, SESSION, NOW + 60_000)
    expect(verifyConnectCsrf(SECRET, USER + 1, SESSION, token, NOW)).toBe(false)
    expect(verifyConnectCsrf(SECRET, USER, 'other-session', token, NOW)).toBe(false)
    expect(verifyConnectCsrf(SECRET, USER, SESSION, token, NOW + 120_000)).toBe(false)
    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`
    expect(verifyConnectCsrf(SECRET, USER, SESSION, tampered, NOW)).toBe(false)
    expect(verifyConnectCsrf(SECRET, USER, SESSION, 'not-a-token', NOW)).toBe(false)
    expect(verifyConnectCsrf('other-secret-other-secret-other', USER, SESSION, token, NOW)).toBe(
      false,
    )
  })
})
