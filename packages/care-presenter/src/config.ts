/**
 * Resolves the exact origin of the other window (R6). The presenter pairs two windows on two
 * origins, so a wrong or missing value must fail loudly, never fall back to `'*'` or a guess.
 */
export interface PeerOriginInput {
  /** The raw build-time value, for example `https://care.arwaud.com`. */
  configured: string | undefined
  /** Local development default, used only when `isDev` is true and nothing is configured. */
  devDefault: string
  isDev: boolean
  /** Env var name for the error message. */
  name: string
}

export function resolvePeerOrigin(input: PeerOriginInput): string {
  const raw = input.configured?.trim() ?? ''
  const value = raw === '' ? (input.isDev ? input.devDefault : '') : raw
  if (value === '') {
    throw new Error(`${input.name} is not set. Presenter mode cannot pair its two windows.`)
  }
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${input.name} is not a valid URL.`)
  }
  if (url.protocol !== 'https:' && !(input.isDev && url.protocol === 'http:')) {
    throw new Error(`${input.name} must be an https origin.`)
  }
  // `origin` drops any path, so a configured `https://care.example.com/` and `.../x` agree.
  return url.origin
}
