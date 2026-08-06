const AUTH_ERROR_MESSAGES: Record<string, string> = {
  deactivated: 'This account is deactivated. Contact your administrator if you need access.',
  not_provisioned:
    'No Quiver account was found for that sign-in. Ask your administrator to provision access.',
  account_mismatch: 'That sign-in does not match the Quiver account for this email.',
  login_failed: 'Sign-in could not be completed. Try again or contact support.',
  cognito: 'Sign-in with your identity provider failed. Try again or contact support.',
  missing_code: 'Sign-in was incomplete. Start again from this page.',
}

export function messageForAuthError(code: string | null | undefined): string {
  if (code == null || code.length === 0) {
    return 'Sign-in could not be completed. Try again.'
  }
  return AUTH_ERROR_MESSAGES[code] ?? 'Sign-in could not be completed. Try again.'
}

/** Read `auth_error` from a location search string (with or without leading `?`). */
export function authErrorFromSearch(search: string): string | null {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  const v = params.get('auth_error')
  return v != null && v.length > 0 ? v : null
}

/** Drop `auth_error` from search while preserving other params. */
export function stripAuthErrorFromSearch(search: string): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  params.delete('auth_error')
  const next = params.toString()
  return next.length > 0 ? `?${next}` : ''
}
