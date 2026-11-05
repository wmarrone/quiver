import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  assertBadValueAddendum,
  BAD_VALUE_ADDENDUM_SHA256,
  fixtureAddendumPin,
  hashFile,
} from './addendum.js'

const mapSha = 'a'.repeat(64)

function determination(path: string, addendumSha?: string): void {
  const extra = addendumSha === undefined ? '' : `\n    bad_value_addendum_sha256: "${addendumSha}"`
  writeFileSync(
    path,
    [
      'determinations:',
      '  - map_version: 6',
      `    map_sha256: "${mapSha}"`,
      '    date: 2026-11-02',
      '    determiner: Mark',
      '    role: privacy officer',
      '    rationale: Fixture record for the bad-value addendum gate.',
      extra,
      '',
    ].join('\n'),
  )
}

describe('bad value addendum gate', () => {
  it('leaves local source alone and refuses a prod clone when the pin is null', () => {
    expect(BAD_VALUE_ADDENDUM_SHA256).toBe(
      '80bc7960a6fc9ee01034ceb51a2cf52ab6b3f28a3add55c9cb78a7384eecf7e7',
    )
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-addendum-'))
    const yaml = join(dir, 'expert-determination.yaml')
    determination(yaml)
    expect(() =>
      assertBadValueAddendum({
        source: 'local',
        determinationPath: yaml,
        mapVersion: 6,
        mapSha256: mapSha,
      }),
    ).not.toThrow()
    expect(() =>
      assertBadValueAddendum({
        source: 'prod-clone',
        pin: null,
        determinationPath: yaml,
        mapVersion: 6,
        mapSha256: mapSha,
      }),
    ).toThrow(/not pinned/)
  })

  it('refuses a missing file, a different hash, and a missing record, and passes a fixture pin', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-addendum-'))
    const yaml = join(dir, 'expert-determination.yaml')
    const file = join(dir, 'addendum.md')
    writeFileSync(file, 'coverage text for the fixture pin\n')
    const pin = hashFile(file)
    determination(yaml, pin)
    expect(() =>
      assertBadValueAddendum({
        source: 'prod-clone',
        pin,
        determinationPath: yaml,
        mapVersion: 6,
        mapSha256: mapSha,
        addendumPath: join(dir, 'missing.md'),
      }),
    ).toThrow(/file is missing/)
    expect(() =>
      assertBadValueAddendum({
        source: 'prod-clone',
        pin: 'b'.repeat(64),
        determinationPath: yaml,
        mapVersion: 6,
        mapSha256: mapSha,
        addendumPath: file,
      }),
    ).toThrow(/hash differs/)
    determination(yaml)
    expect(() =>
      assertBadValueAddendum({
        source: 'prod-clone',
        pin,
        determinationPath: yaml,
        mapVersion: 6,
        mapSha256: mapSha,
        addendumPath: file,
      }),
    ).toThrow(/record is missing/)
    determination(yaml, pin)
    expect(() =>
      assertBadValueAddendum({
        source: 'prod-clone',
        pin,
        determinationPath: yaml,
        mapVersion: 6,
        mapSha256: mapSha,
        addendumPath: file,
      }),
    ).not.toThrow()
    expect(fixtureAddendumPin()).toMatch(/^[0-9a-f]{64}$/)
  })
})
