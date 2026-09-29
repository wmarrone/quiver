/**
 * HIMSA hosts for the two targets Quiver calls. Selected by HIMSA_NOAH_ES_TARGET
 * in config/env.ts. This module does not read the environment.
 *
 * The US portal is published: portal.us.noah-es.com.
 * The US API host was reached on the same infrastructure as idp-us and is still
 * pending HIMSA's written confirmation.
 * IdP hosts are not a browser redirect allowlist. tokenUrl is server-side only.
 */

export type NoahEsTargetName = 'qa' | 'us'

export type NoahEsTargetBundle = {
  /** Empty when NOAH ES is off. The platform client secret must name the same target. */
  name: NoahEsTargetName | ''
  tokenUrl: string
  tokenHosts: readonly string[]
  apiBaseUrl: string
  apiHosts: readonly string[]
  portalHosts: readonly string[]
}

const DISABLED: NoahEsTargetBundle = {
  name: '',
  tokenUrl: '',
  tokenHosts: [],
  apiBaseUrl: '',
  apiHosts: [],
  portalHosts: [],
}

type NoahEsTargetRow = {
  tokenUrl: string
  apiHosts: readonly string[]
  portalHosts: readonly string[]
}

const ROWS: Record<NoahEsTargetName, NoahEsTargetRow> = {
  qa: {
    tokenUrl: 'https://idp-qa-eu.himsa-sso.com/connect/token',
    apiHosts: ['api.qa.eu.noah-es.com'],
    portalHosts: ['portal.qa.eu.noah-es.com'],
  },
  us: {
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
  const tokenHost = httpsHost(row.tokenUrl)
  const apiHost = row.apiHosts[0]
  if (
    tokenHost == null ||
    apiHost == null ||
    row.apiHosts.length === 0 ||
    row.portalHosts.length === 0
  ) {
    return DISABLED
  }
  return {
    name: key,
    tokenUrl: row.tokenUrl,
    tokenHosts: [tokenHost],
    apiBaseUrl: `https://${apiHost}`,
    apiHosts: row.apiHosts,
    portalHosts: row.portalHosts,
  }
}
