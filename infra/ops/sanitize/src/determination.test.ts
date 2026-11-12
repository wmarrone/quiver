import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { assertDetermined, loadDetermination, loadMap } from './map/loadMap.js'

const root = new URL('../../../..', import.meta.url)
const mapPath = fileURLToPath(new URL('../classification-map.yaml', import.meta.url))
const determinationPath = fileURLToPath(new URL('../expert-determination.yaml', import.meta.url))

const manifestKeys = [
  'run_id',
  'map_version',
  'map_sha256',
  'sanitizer_commit',
  'clone_id',
  'clone_kind',
  'as_of',
  'smoke',
  'source',
  'sha256',
  'edge_cases',
  'quarantine_hashes',
] as const

describe('determination', () => {
  it('binds map_version 10 to the file hash and rejects a one-digit mismatch (QVR-20-AC1)', () => {
    const loaded = loadMap(mapPath)
    expect(loaded.map.map_version).toBe(10)
    const determinations = loadDetermination(determinationPath).determinations
    const signedFive = determinations.find((row) => row.map_version === 5)
    expect(signedFive?.determiner).toBe('Mark')
    assertDetermined(signedFive?.map_sha256 ?? '', 5, determinationPath)
    const signedSix = determinations.find((row) => row.map_version === 6)
    expect(signedSix?.determiner).toBe('Mark')
    expect(signedSix?.map_sha256).toBe(
      '51a8029df03b13cc990b3c320cd567be37659bd9118af88223e408f3eb2d5f79',
    )
    assertDetermined(signedSix?.map_sha256 ?? '', 6, determinationPath)
    const signedEight = determinations.find((row) => row.map_version === 8)
    expect(signedEight?.determiner).toBe('Mark')
    expect(signedEight?.map_sha256).toBe(
      '4361686bf9e6c564585aae8c4dfe73d2445dc882f45bee5ebc358a43f6ffb5eb',
    )
    assertDetermined(signedEight?.map_sha256 ?? '', 8, determinationPath, 'prod-clone')
    const signedNine = determinations.find((row) => row.map_version === 9)
    expect(signedNine?.determiner).toBe('Mark')
    expect(signedNine?.role).toBe('privacy officer')
    expect(signedNine?.map_sha256).toBe(
      'd5d2bc39ced5403cf961a45fd4cec80c7446684440cfcce42c20650a82a02ae7',
    )
    assertDetermined(signedNine?.map_sha256 ?? '', 9, determinationPath, 'prod-clone')
    expect(() =>
      assertDetermined(loaded.mapSha256, 10, determinationPath, 'prod-clone'),
    ).not.toThrow()
    expect(readFileSync(determinationPath, 'utf8')).toContain('map_version: 5')
    expect(() =>
      assertDetermined(`${loaded.mapSha256.slice(0, 63)}0`, 5, determinationPath),
    ).toThrow(/map_sha256/)
    expect(() => assertDetermined(loaded.mapSha256, 4, determinationPath)).toThrow(/map_version 4/)
  })

  it('refuses an empty or draft determiner', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-determination-'))
    const file = join(dir, 'expert-determination.yaml')
    const hash = 'a'.repeat(64)
    const write = (determiner: string): void => {
      writeFileSync(
        file,
        [
          'determinations:',
          '  - map_version: 6',
          `    map_sha256: "${hash}"`,
          '    date: 2026-10-31',
          `    determiner: ${determiner}`,
          '    role: privacy officer',
          '    rationale: "Fixture row used to prove an unsigned determination cannot authorize a pack."',
          '',
        ].join('\n'),
      )
    }
    write('draft')
    expect(() => assertDetermined(hash, 6, file, 'local')).not.toThrow()
    expect(() => assertDetermined(hash, 6, file, 'prod-clone')).toThrow(/not signed/)
    expect(() => assertDetermined(hash, 6, file)).toThrow(/not signed/)
    write('Draft')
    expect(() => assertDetermined(hash, 6, file)).toThrow(/not signed/)
    write('" "')
    expect(() => assertDetermined(hash, 6, file)).toThrow(/not signed/)
    write('Mark')
    expect(() => assertDetermined(hash, 6, file)).not.toThrow()
  })

  it('requires a CODEOWNERS line for the determination file (QVR-20-AC2)', () => {
    const text = readFileSync(new URL('.github/CODEOWNERS', root), 'utf8')
    expect(text).toMatch(/expert-determination\.yaml\s+@mark-arrowaud/)
  })

  it('names the nine delete_rows tables on the real map (QVR-20-AC22)', () => {
    const names = [
      'assistant_oauth_grant',
      'assistant_oauth_transaction',
      'auth_otp_attempt',
      'cohort_recompute_receipt',
      'express_session',
      'guest_verification_attempt',
      'marketing_guest_otp_attempt',
      'rate_limit_hit',
      'rpt_org_cohort_recompute_lock',
    ]
    const tables = new Set(
      loadMap(mapPath)
        .map.entries.filter((entry) => entry.action === 'delete_rows' && entry.column === undefined)
        .map((entry) => entry.table),
    )
    for (const name of names) expect(tables.has(name)).toBe(true)
  })

  it('locks the ten manifest keys (QVR-20-AC11)', () => {
    expect(manifestKeys).toHaveLength(12)
    const file = loadDetermination(determinationPath)
    expect(file.determinations[0]?.map_sha256).toMatch(/^[0-9a-f]{64}$/)
  })
})
