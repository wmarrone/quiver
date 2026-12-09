import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { getSafeNextUrl } from '../../services/auth/safeNextUrl'

const hostileFixtures = JSON.parse(
  readFileSync(
    join(__dirname, '../../../../../packages/types/test-fixtures/hostileNextUrls.json'),
    'utf8',
  ),
) as { rejected: string[]; sameOriginPreserved: string[] }

describe('getSafeNextUrl', () => {
  const orig = process.env.AUTH_REDIRECT_HOST_ALLOWLIST
  const base = 'https://app.example.invalid'

  beforeEach(() => {
    process.env.AUTH_REDIRECT_HOST_ALLOWLIST = 'app.example.invalid,localhost:3001'
  })

  afterEach(() => {
    if (orig === undefined) {
      delete process.env.AUTH_REDIRECT_HOST_ALLOWLIST
    } else {
      process.env.AUTH_REDIRECT_HOST_ALLOWLIST = orig
    }
  })

  it('uses default path for empty next', () => {
    const u = getSafeNextUrl(undefined, {
      spaBaseUrl: base,
      defaultPath: '/dash',
    })
    expect(u).toBe(`${base}/dash`)
  })

  it('resolves same-origin relative next including validated practice query', () => {
    const visit =
      '/clinical-review/pat000000000000000000001/visits/vis000000000000000000001?practice=org000000000000000000001'
    const u = getSafeNextUrl(visit, { spaBaseUrl: base, defaultPath: '/' })
    expect(u).toBe(`${base}${visit}`)
  })

  it('allows allowlisted host', () => {
    const u = getSafeNextUrl(`${base}/ok`, {
      spaBaseUrl: base,
      defaultPath: '/',
    })
    expect(u).toBe(`${base}/ok`)
  })

  it('rejects every shared hostile next fixture (QVR-245 AC 13)', () => {
    for (const bad of hostileFixtures.rejected) {
      const u = getSafeNextUrl(bad, { spaBaseUrl: base, defaultPath: '/home' })
      expect(u, `must reject: ${JSON.stringify(bad)}`).toBe(`${base}/home`)
    }
  })

  it('keeps encoded-slash paths strictly same-origin (QVR-245 AC 13)', () => {
    for (const encoded of hostileFixtures.sameOriginPreserved) {
      const u = getSafeNextUrl(encoded, { spaBaseUrl: base, defaultPath: '/home' })
      expect(new URL(u).origin).toBe(base)
      expect(u).toBe(`${base}${encoded}`)
    }
  })
})
