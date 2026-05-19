#!/usr/bin/env npx tsx
/**
 * Post-deploy smoke checks.
 *
 * Env:
 *   SMOKE_BASE_URL — API origin, e.g. https://api-nonprod.example.com
 *   QUIVER_SMOKE_SESSION_COOKIE — raw `Cookie` header value for a platform-admin session (optional;
 *     when unset, admin endpoint checks are skipped with a log line).
 *   SMOKE_AUTH_DOMAIN_SLUG — optional; when set with cookie, GET /api/auth-domains/:slug is checked.
 *   SMOKE_ORG_SLUG — optional; when set with cookie, GET /api/orgs/:slug/relationships is checked.
 */

function parseArgs(argv: string[]): { baseUrl: string | null } {
  let baseUrl: string | null = process.env.SMOKE_BASE_URL ?? null
  for (const a of argv) {
    if (a.startsWith('--base-url=')) {
      baseUrl = a.slice('--base-url='.length).trim() || null
    }
  }
  return { baseUrl }
}

function fail(msg: string): never {
  console.error(`[smoke] FAIL: ${msg}`)
  process.exit(1)
}

async function expectStatus(label: string, res: Response, want: number): Promise<void> {
  if (res.status !== want) {
    const t = await res.text().catch(() => '')
    fail(`${label}: expected HTTP ${want}, got ${res.status} body=${t.slice(0, 400)}`)
  }
}

async function main(): Promise<void> {
  const { baseUrl: fromArgs } = parseArgs(process.argv.slice(2))
  const baseUrl = (fromArgs ?? process.env.SMOKE_BASE_URL ?? '').replace(/\/+$/, '')
  if (baseUrl.length === 0) {
    fail('Set SMOKE_BASE_URL or pass --base-url=https://...')
  }

  const cookie = process.env.QUIVER_SMOKE_SESSION_COOKIE?.trim() ?? ''
  const authDomainSlug = process.env.SMOKE_AUTH_DOMAIN_SLUG?.trim() ?? ''
  const orgSlug = process.env.SMOKE_ORG_SLUG?.trim() ?? ''

  const rHealthz = await fetch(`${baseUrl}/healthz`)
  await expectStatus('GET /healthz', rHealthz, 200)
  const hz = (await rHealthz.json()) as { status?: string; version?: string; env?: string }
  if (hz.status !== 'ok') {
    fail(`GET /healthz: expected body.status ok, got ${JSON.stringify(hz)}`)
  }

  // Version surfaces — fail loud if missing, since this is the signal we use
  // to confirm "the deploy that finished is actually the deploy that's serving".
  const headerVersion = rHealthz.headers.get('x-quiver-version') ?? ''
  const headerEnv = rHealthz.headers.get('x-quiver-env') ?? ''
  if (headerVersion === '') {
    fail('GET /healthz: missing X-Quiver-Version response header')
  }
  if (headerEnv === '') {
    fail('GET /healthz: missing X-Quiver-Env response header')
  }
  if (hz.version == null || hz.version === '') {
    fail(`GET /healthz: missing body.version (got ${JSON.stringify(hz)})`)
  }
  if (hz.env == null || hz.env === '') {
    fail(`GET /healthz: missing body.env (got ${JSON.stringify(hz)})`)
  }
  if (hz.version !== headerVersion) {
    fail(
      `Version mismatch: header X-Quiver-Version=${headerVersion} but body.version=${hz.version}`,
    )
  }
  console.log(`[smoke] version=${headerVersion} env=${headerEnv}`)

  const rSessAnon = await fetch(`${baseUrl}/auth/session`)
  await expectStatus('GET /auth/session (anonymous)', rSessAnon, 401)

  if (cookie.length === 0) {
    console.warn(
      '[smoke] QUIVER_SMOKE_SESSION_COOKIE unset — skipping authenticated /api/orgs and /api/auth-domains checks',
    )
    console.log('[smoke] OK (anonymous checks only)')
    return
  }

  const rSess = await fetch(`${baseUrl}/auth/session`, {
    headers: { cookie },
  })
  await expectStatus('GET /auth/session (with cookie)', rSess, 200)

  const rOrgs = await fetch(`${baseUrl}/api/orgs`, {
    headers: { cookie },
  })
  await expectStatus('GET /api/orgs (platform admin)', rOrgs, 200)

  const rAuthDomainsList = await fetch(`${baseUrl}/api/auth-domains`, {
    headers: { cookie },
  })
  await expectStatus('GET /api/auth-domains (platform admin)', rAuthDomainsList, 200)

  if (orgSlug.length > 0) {
    const rRel = await fetch(`${baseUrl}/api/orgs/${encodeURIComponent(orgSlug)}/relationships`, {
      headers: { cookie },
    })
    await expectStatus(`GET /api/orgs/${orgSlug}/relationships`, rRel, 200)
  } else {
    console.warn(
      '[smoke] SMOKE_ORG_SLUG unset — skipping GET /api/orgs/:slug/relationships (set to run that check)',
    )
  }

  if (authDomainSlug.length > 0) {
    const rAd = await fetch(`${baseUrl}/api/auth-domains/${encodeURIComponent(authDomainSlug)}`, {
      headers: { cookie },
    })
    await expectStatus(`GET /api/auth-domains/${authDomainSlug}`, rAd, 200)
  } else {
    console.warn(
      '[smoke] SMOKE_AUTH_DOMAIN_SLUG unset — skipping GET /api/auth-domains/:slug (set to run that check)',
    )
  }

  console.log('[smoke] OK')
}

main().catch((e) => {
  const msg = e instanceof Error ? e.message : String(e)
  fail(`request failed: ${msg}`)
})
