import { describe, expect, it } from 'vitest'
import {
  authErrorFromSearch,
  messageForAuthError,
  stripAuthErrorFromSearch,
} from '@/lib/authErrorMessages'

describe('authErrorMessages', () => {
  it('maps known auth_error codes', () => {
    expect(messageForAuthError('not_provisioned')).toMatch(/No Quiver account/)
    expect(messageForAuthError('deactivated')).toMatch(/deactivated/)
    expect(messageForAuthError('account_mismatch')).toMatch(/does not match/)
    expect(messageForAuthError('login_failed')).toMatch(/could not be completed/)
    expect(messageForAuthError('cognito')).toMatch(/identity provider/)
    expect(messageForAuthError('missing_code')).toMatch(/incomplete/)
  })

  it('falls back for unknown codes', () => {
    expect(messageForAuthError('weird')).toMatch(/Try again/)
    expect(messageForAuthError(null)).toMatch(/Try again/)
  })

  it('parses and strips auth_error from search', () => {
    expect(authErrorFromSearch('?auth_error=not_provisioned&next=/')).toBe('not_provisioned')
    expect(stripAuthErrorFromSearch('?auth_error=not_provisioned&foo=1')).toBe('?foo=1')
    expect(stripAuthErrorFromSearch('?auth_error=login_failed')).toBe('')
  })
})
