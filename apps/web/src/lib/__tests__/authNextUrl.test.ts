import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildSignInNextFromLocation, safeNextPath } from '../authNextUrl'

const hostileFixtures = JSON.parse(
  readFileSync(
    join(__dirname, '../../../../../packages/types/test-fixtures/hostileNextUrls.json'),
    'utf8',
  ),
) as { rejected: string[]; sameOriginPreserved: string[] }

const ORIGIN = 'https://app.example.invalid'

describe('authNextUrl (QVR-245 AC 13)', () => {
  it('buildSignInNextFromLocation preserves pathname + validated practice only and strips auth_error and unknown params', () => {
    expect(
      buildSignInNextFromLocation(
        {
          pathname: '/clinical-review/pat000000000000000000001/visits/vis000000000000000000001',
          search: '?practice=org000000000000000000001&auth_error=expired&extra=1',
        },
        ORIGIN,
      ),
    ).toBe(
      '/clinical-review/pat000000000000000000001/visits/vis000000000000000000001?practice=org000000000000000000001',
    )

    // Invalid practice slug (too long, non-alphanumeric, or traversal) is dropped
    expect(
      buildSignInNextFromLocation(
        {
          pathname: '/clinical-review/pat000000000000000000001',
          search: '?practice=bad-slug!&auth_error=1',
        },
        ORIGIN,
      ),
    ).toBe('/clinical-review/pat000000000000000000001')

    expect(
      buildSignInNextFromLocation(
        {
          pathname: '/clinical-review/pat000000000000000000001',
          search: '?practice=1234567890123456789012345',
        },
        ORIGIN,
      ),
    ).toBe('/clinical-review/pat000000000000000000001')

    expect(
      buildSignInNextFromLocation(
        { pathname: '//external.invalid', search: '?practice=org1' },
        ORIGIN,
      ),
    ).toBe('/?practice=org1')
    expect(buildSignInNextFromLocation(null, ORIGIN)).toBe('/')
  })

  it('safeNextPath rejects every shared hostile fixture', () => {
    for (const bad of hostileFixtures.rejected) {
      expect(safeNextPath(bad, ORIGIN), `must reject: ${JSON.stringify(bad)}`).toBe('/')
    }
  })

  it('safeNextPath keeps encoded-slash paths same-origin', () => {
    for (const encoded of hostileFixtures.sameOriginPreserved) {
      expect(safeNextPath(encoded, ORIGIN)).toBe(encoded)
    }
  })

  it('safeNextPath converts same-origin absolute URLs to path + validated practice only, dropping auth_error and unknown params (BH245C-2)', () => {
    const visit =
      '/clinical-review/pat000000000000000000001/visits/vis000000000000000000001?practice=org000000000000000000001'
    expect(safeNextPath(`${ORIGIN}${visit}`, ORIGIN)).toBe(visit)
    expect(safeNextPath(`https://other.invalid${visit}`, ORIGIN)).toBe('/')
    expect(safeNextPath(visit, ORIGIN)).toBe(visit)

    // BH245C-2: auth_error and arbitrary query keys are stripped on both relative and absolute URLs
    expect(safeNextPath(`${visit}&auth_error=expired&unknownKey=dropme`, ORIGIN)).toBe(visit)
    expect(safeNextPath(`${ORIGIN}${visit}&auth_error=expired&unknownKey=dropme`, ORIGIN)).toBe(
      visit,
    )

    // Invalid practice slug is also stripped while retaining the validated pathname
    expect(
      safeNextPath(
        `${ORIGIN}/clinical-review/pat000000000000000000001?practice=bad-slug!&auth_error=1&foo=bar`,
        ORIGIN,
      ),
    ).toBe('/clinical-review/pat000000000000000000001')
  })
})
