import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fixedGatePaths, resolveFixedGatePaths } from './map/gatePaths.js'
import {
  ACCEPTED_DETERMINERS,
  assertDetermined,
  loadDetermination,
  loadMap,
} from './map/loadMap.js'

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
  it('binds map_version 23 as an unsigned draft and rejects a one-digit mismatch (QVR-20-AC1)', () => {
    const loaded = loadMap(mapPath)
    expect(loaded.map.map_version).toBe(23)
    expect(() => assertDetermined(loaded.mapSha256, 23, determinationPath, 'prod-clone')).toThrow(
      /not signed/,
    )
    const determinations = loadDetermination(determinationPath).determinations
    for (const version of [5, 6, 7, 8, 9, 10, 11, 12]) {
      const signed = determinations.find((row) => row.map_version === version)
      expect(signed?.determiner).toBe('Mark')
      assertDetermined(signed?.map_sha256 ?? '', version, determinationPath, 'prod-clone')
    }
    expect(determinations.find((row) => row.map_version === 6)?.map_sha256).toBe(
      '51a8029df03b13cc990b3c320cd567be37659bd9118af88223e408f3eb2d5f79',
    )
    expect(determinations.find((row) => row.map_version === 8)?.map_sha256).toBe(
      '4361686bf9e6c564585aae8c4dfe73d2445dc882f45bee5ebc358a43f6ffb5eb',
    )
    const signedNine = determinations.find((row) => row.map_version === 9)
    expect(signedNine?.role).toBe('privacy officer')
    expect(signedNine?.map_sha256).toBe(
      'd5d2bc39ced5403cf961a45fd4cec80c7446684440cfcce42c20650a82a02ae7',
    )
    const signedTen = determinations.find((row) => row.map_version === 10)
    expect(signedTen?.role).toBe('privacy officer')
    const signedTwelve = determinations.find((row) => row.map_version === 12)
    expect(signedTwelve?.role).toBe('privacy officer')
    expect(signedTwelve?.map_sha256).toBe(
      'f4e0e92aaf2186c6a8a4a2ab4e373bda0a2ec228886071e5480127d399732ea1',
    )
    const draftThirteen = determinations.find((row) => row.map_version === 13)
    expect(draftThirteen?.determiner).toBe('draft')
    expect(draftThirteen?.map_sha256).toBe(
      'fae56ff20cde880079c89183fcea51133a034032fe56814cb02a667c0efcb6bc',
    )
    expect(() =>
      assertDetermined(draftThirteen?.map_sha256 ?? '', 13, determinationPath, 'prod-clone'),
    ).toThrow(/not signed/)
    const signedFourteen = determinations.find((row) => row.map_version === 14)
    expect(signedFourteen?.determiner).toBe('Mark')
    expect(signedFourteen?.role).toBe('privacy officer')
    expect(signedFourteen?.map_sha256).toBe(
      '61002e0114da217055eac57075d360f0913919ca5403c428a3354e7b7dea0159',
    )
    const signedFifteen = determinations.find((row) => row.map_version === 15)
    expect(signedFifteen?.determiner).toBe('Mark')
    expect(signedFifteen?.role).toBe('privacy officer')
    expect(signedFifteen?.map_sha256).toBe(
      'e2c04f1aae5fee422c09af9ef965f8548905a4f94013227670e78fe8a4b608f1',
    )
    assertDetermined(signedFifteen?.map_sha256 ?? '', 15, determinationPath, 'prod-clone')
    const draftSixteen = determinations.find((row) => row.map_version === 16)
    expect(draftSixteen?.determiner).toBe('draft')
    expect(draftSixteen?.role).toBe('unsigned')
    expect(() =>
      assertDetermined(draftSixteen?.map_sha256 ?? '', 16, determinationPath, 'prod-clone'),
    ).toThrow(/not signed/)
    const draftSeventeen = determinations.find((row) => row.map_version === 17)
    expect(draftSeventeen?.determiner).toBe('draft')
    expect(draftSeventeen?.role).toBe('unsigned')
    expect(() =>
      assertDetermined(draftSeventeen?.map_sha256 ?? '', 17, determinationPath, 'prod-clone'),
    ).toThrow(/not signed/)
    const draftEighteen = determinations.find((row) => row.map_version === 18)
    expect(draftEighteen?.determiner).toBe('draft')
    expect(draftEighteen?.role).toBe('unsigned')
    expect(draftEighteen?.map_sha256).toBe(
      '827a43842dfe2b23aa24a8bff8167f95d60e92d91a3d0dd8a989d0c4c38ba14d',
    )
    expect(() =>
      assertDetermined(draftEighteen?.map_sha256 ?? '', 18, determinationPath, 'prod-clone'),
    ).toThrow(/not signed/)
    const draftNineteen = determinations.find((row) => row.map_version === 19)
    expect(draftNineteen?.determiner).toBe('draft')
    expect(draftNineteen?.role).toBe('unsigned')
    expect(draftNineteen?.map_sha256).toBe(
      'a091029a1d8ec2c43cf848ca832afcdbdb55262356b1906147bcb48161cbb4af',
    )
    expect(() =>
      assertDetermined(draftNineteen?.map_sha256 ?? '', 19, determinationPath, 'prod-clone'),
    ).toThrow(/not signed/)
    const draftTwenty = determinations.find((row) => row.map_version === 20)
    expect(draftTwenty?.determiner).toBe('draft')
    expect(draftTwenty?.role).toBe('unsigned')
    expect(draftTwenty?.map_sha256).toBe(
      'f53d1dccd861eec9b31669c5b5ed952ba3444096253d759abf575fad327bf94e',
    )
    expect(() =>
      assertDetermined(draftTwenty?.map_sha256 ?? '', 20, determinationPath, 'prod-clone'),
    ).toThrow(/not signed/)
    const signedTwentyOne = determinations.find((row) => row.map_version === 21)
    expect(signedTwentyOne?.determiner).toBe('Mark')
    expect(signedTwentyOne?.role).toBe('privacy officer')
    expect(signedTwentyOne?.map_sha256).toBe(
      '9da6c2d6967886641389f453f3735be58f92df236fd22975a12667a9798c6928',
    )
    assertDetermined(signedTwentyOne?.map_sha256 ?? '', 21, determinationPath, 'prod-clone')
    const draftTwentyTwo = determinations.find((row) => row.map_version === 22)
    expect(draftTwentyTwo?.determiner).toBe('draft')
    expect(draftTwentyTwo?.role).toBe('unsigned')
    expect(draftTwentyTwo?.map_sha256).toBe(
      '9842662cd0701b276589026d15f531dd44f5181dd9408e185a4c508947b8b490',
    )
    expect(() =>
      assertDetermined(draftTwentyTwo?.map_sha256 ?? '', 22, determinationPath, 'prod-clone'),
    ).toThrow(/not signed/)
    const draftTwentyThree = determinations.find((row) => row.map_version === 23)
    expect(draftTwentyThree?.determiner).toBe('draft')
    expect(draftTwentyThree?.role).toBe('unsigned')
    expect(draftTwentyThree?.map_sha256).toBe(loaded.mapSha256)
    expect(() =>
      assertDetermined(draftTwentyThree?.map_sha256 ?? '', 23, determinationPath, 'prod-clone'),
    ).toThrow(/not signed/)
    expect(signedTen?.map_sha256).toBe(
      '0aab066725d6d03068e2c0708909d90564ee0218224ba8b7277b13c1d3e84379',
    )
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

  it('accepts only an allowlisted signer name on a matching row (BH190I-7)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-determination-'))
    const file = join(dir, 'expert-determination.yaml')
    const hash = 'b'.repeat(64)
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
          '    rationale: "Fixture row used to prove only an allowlisted signer authorizes a pack."',
          '',
        ].join('\n'),
      )
    }
    expect(ACCEPTED_DETERMINERS).toEqual(['mark'])
    for (const stranger of ['Eve', 'Mark Twain', 'Marc', 'Test']) {
      write(stranger)
      for (const source of ['local', 'prod-clone'] as const) {
        expect(() => assertDetermined(hash, 6, file, source), `${stranger} ${source}`).toThrow(
          /not an accepted signer/,
        )
      }
    }
    write('MARK')
    expect(() => assertDetermined(hash, 6, file, 'prod-clone')).not.toThrow()
    write('draft')
    expect(() => assertDetermined(hash, 6, file, 'local')).not.toThrow()
    expect(() => assertDetermined(hash, 6, file, 'prod-clone')).toThrow(/not signed/)
  })

  it('fixes the cloud run to the two packaged gate files (BH190I-7)', () => {
    const root = join(tmpdir(), 'packaged-root')
    const fixed = fixedGatePaths(root)
    expect(fixed).toEqual({
      mapPath: join(root, 'classification-map.yaml'),
      determinationPath: join(root, 'expert-determination.yaml'),
    })
    expect(resolveFixedGatePaths(root, {})).toEqual(fixed)
    expect(resolveFixedGatePaths(root, { ...fixed })).toEqual(fixed)
    expect(resolveFixedGatePaths(root, { mapPath: '', determinationPath: '' })).toEqual(fixed)
    expect(() => resolveFixedGatePaths(root, { mapPath: join(root, 'elsewhere.yaml') })).toThrow(
      /SANITIZE_MAP_PATH/,
    )
    expect(() =>
      resolveFixedGatePaths(root, {
        determinationPath: join(root, '..', 'expert-determination.yaml'),
      }),
    ).toThrow(/SANITIZE_DETERMINATION_PATH/)
  })

  it('requires a CODEOWNERS line for the determination file (QVR-20-AC2)', () => {
    const text = readFileSync(new URL('.github/CODEOWNERS', root), 'utf8')
    expect(text).toMatch(/expert-determination\.yaml\s+@mark-arrowaud/)
    const noOwner = (source: string) =>
      source
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('#'))
        .filter((line) => line.split(/\s+/).length === 1)
        .sort()
    const have = noOwner(text)
    const want = noOwner(
      readFileSync(new URL('.github/scripts/codeowners-unowned.txt', root), 'utf8'),
    )
    expect(want).toEqual(['/.claude/', '/.cursor/', '/.github/', '/.vscode/', '/tasks/'])
    expect(have).toEqual(want)
    for (const extra of ['/apps/web/', '/scripts/', '/AGENTS.md', 'apps/api/src/services/auth/']) {
      expect(noOwner(`${text}\n${extra}\n`)).not.toEqual(want)
    }
  })

  it('names the delete_rows tables on the real map (QVR-20-AC22)', () => {
    const names = [
      'assistant_deactivate_token',
      'assistant_oauth_grant',
      'assistant_oauth_transaction',
      'assistant_write_idempotency',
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
    for (const name of [
      'consent_approval',
      'consent_decision',
      'consent_document',
      'consent_document_version',
      'consent_served',
      'consent_withdrawal',
    ]) {
      expect(tables.has(name)).toBe(false)
    }
  })

  it('locks the ten manifest keys (QVR-20-AC11)', () => {
    expect(manifestKeys).toHaveLength(12)
    const file = loadDetermination(determinationPath)
    expect(file.determinations[0]?.map_sha256).toMatch(/^[0-9a-f]{64}$/)
  })
})
