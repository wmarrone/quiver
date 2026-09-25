/**
 * HIMSA hosts for the two targets Quiver calls. Selected by HIMSA_NOAH_ES_TARGET
 * in config/env.ts. This module does not read the environment.
 *
 * Issuers keep the trailing slash. jose compares `iss` exactly.
 * The US portal is published: portal.us.noah-es.com.
 * The US API host was reached on the same infrastructure as idp-us and is still
 * pending HIMSA's written confirmation.
 */

export type NoahEsTargetBundle = {
  issuer: string
  jwksUrl: string
  authorizeUrl: string
  tokenUrl: string
  idpHosts: readonly string[]
  apiHosts: readonly string[]
  portalHosts: readonly string[]
}

const DISABLED: NoahEsTargetBundle = {
  issuer: '',
  jwksUrl: '',
  authorizeUrl: '',
  tokenUrl: '',
  idpHosts: [],
  apiHosts: [],
  portalHosts: [],
}

type NoahEsTargetRow = {
  issuer: string
  jwksUrl: string
  authorizeUrl: string
  tokenUrl: string
  apiHosts: readonly string[]
  portalHosts: readonly string[]
}

const ROWS: Record<'qa' | 'us', NoahEsTargetRow> = {
  qa: {
    issuer: 'https://idp-qa-eu.himsa-sso.com/',
    jwksUrl: 'https://idp-qa-eu.himsa-sso.com/.well-known/jwks',
    authorizeUrl: 'https://idp-qa-eu.himsa-sso.com/connect/authorize',
    tokenUrl: 'https://idp-qa-eu.himsa-sso.com/connect/token',
    apiHosts: ['api.qa.eu.noah-es.com'],
    portalHosts: ['portal.qa.eu.noah-es.com'],
  },
  us: {
    issuer: 'https://idp-us.himsa-sso.com/',
    jwksUrl: 'https://idp-us.himsa-sso.com/.well-known/jwks',
    authorizeUrl: 'https://idp-us.himsa-sso.com/connect/authorize',
    tokenUrl: 'https://idp-us.himsa-sso.com/connect/token',
    apiHosts: ['api.us.noah-es.com'],
    portalHosts: ['portal.us.noah-es.com'],
  },
}

function httpsHost(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') {
    return null
  }
  return url.hostname.toLowerCase()
}

/** `qa` and `us` only. Any other name, including empty, returns empty URLs and allowlists. */
export function resolveNoahEsTarget(name: string): NoahEsTargetBundle {
  const key = name.trim().toLowerCase()
  if (key !== 'qa' && key !== 'us') {
    return DISABLED
  }
  const row = ROWS[key]
  const idpHosts = [row.issuer, row.jwksUrl, row.authorizeUrl, row.tokenUrl].flatMap((raw) => {
    const host = httpsHost(raw)
    return host == null ? [] : [host]
  })
  if (
    idpHosts.length !== 4 ||
    row.apiHosts.length === 0 ||
    row.portalHosts.length === 0
  ) {
    return DISABLED
  }
  return {
    issuer: row.issuer,
    jwksUrl: row.jwksUrl,
    authorizeUrl: row.authorizeUrl,
    tokenUrl: row.tokenUrl,
    idpHosts: [...new Set(idpHosts)],
    apiHosts: row.apiHosts,
    portalHosts: row.portalHosts,
  }
}
