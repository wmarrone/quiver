import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { signedDetermination } from '../testSetup/signedDetermination.js'
import { assertRunId, preflight, readMysqldumpVersion } from './preflight.js'

const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))
const determinationPath = fileURLToPath(new URL('../../expert-determination.yaml', import.meta.url))
const runId = '20261028-abcd1234'

describe('preflight (QVR-20-AC21)', () => {
  it('refuses mysqldump 8.4 and a run id that contains prod', async () => {
    await expect(
      preflight({
        runId,
        mapPath,
        determinationPath,
        mysqldumpVersion: async () => 'mysqldump  Ver 8.4.1',
      }),
    ).rejects.toThrow(/8\.0/)
    expect(() => assertRunId('20261028-prod1234')).toThrow(/prod or test/)
    expect(() => assertRunId('not-a-run')).toThrow(/run id/)
  })

  it('accepts mysqldump 8.0.39 and a signed determination', async () => {
    const map = loadMap(mapPath)
    const loaded = await preflight({
      runId,
      mapPath,
      source: 'local',
      determinationPath: signedDetermination(map.mapSha256, map.map.map_version),
      mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39 for Linux',
    })
    expect(loaded.map.map_version).toBe(12)
    expect(loaded.mapSha256).toMatch(/^[0-9a-f]{64}$/)
    await expect(
      preflight({
        runId,
        mapPath,
        source: 'local',
        determinationPath,
        mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39 for Linux',
      }),
    ).resolves.toMatchObject({ mapSha256: map.mapSha256 })
    // The committed map_version 12 row is signed, so the real file authorizes a prod-clone pack.
    await expect(
      preflight({
        runId,
        mapPath,
        source: 'prod-clone',
        determinationPath,
        mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39 for Linux',
      }),
    ).resolves.toMatchObject({ mapSha256: map.mapSha256 })
    // A draft row for the same hash is still refused for a prod-clone pack.
    const draftDir = mkdtempSync(join(tmpdir(), 'sanitize-preflight-draft-'))
    const draftFile = join(draftDir, 'expert-determination.yaml')
    writeFileSync(
      draftFile,
      [
        'determinations:',
        `  - map_version: ${map.map.map_version}`,
        `    map_sha256: "${map.mapSha256}"`,
        '    date: 2026-11-15',
        '    determiner: draft',
        '    role: unsigned',
        '    rationale: Fixture draft row that must not authorize a prod-clone pack.',
        '',
      ].join('\n'),
    )
    await expect(
      preflight({
        runId,
        mapPath,
        source: 'prod-clone',
        determinationPath: draftFile,
        mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39 for Linux',
      }),
    ).rejects.toThrow(/not signed/)
    await expect(
      preflight({
        runId,
        mapPath,
        source: 'prod-clone',
        determinationPath: signedDetermination(map.mapSha256, map.map.map_version),
        mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39 for Linux',
      }),
    ).resolves.toMatchObject({ mapSha256: map.mapSha256 })
  }, 20_000)

  it('throws when the map sha has no determination entry', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-preflight-'))
    const file = join(dir, 'expert-determination.yaml')
    writeFileSync(
      file,
      [
        'determinations:',
        '  - map_version: 5',
        '    map_sha256: "0000000000000000000000000000000000000000000000000000000000000000"',
        '    date: 2026-10-28',
        '    determiner: Mark',
        '    role: privacy officer',
        '    rationale: This fixture determination does not match the map bytes.',
        '',
      ].join('\n'),
    )
    await expect(
      preflight({
        runId,
        mapPath,
        source: 'local',
        determinationPath: file,
        mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39',
      }),
    ).rejects.toThrow(/no determination/)
  })

  it('reads the version through an injected exec', async () => {
    await expect(
      readMysqldumpVersion(async () => ({ stdout: 'mysqldump  Ver 8.0.39' })),
    ).resolves.toContain('8.0.39')
  })

  it('reads the version from mysqldump on PATH', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-mysqldump-'))
    const bin = join(dir, 'mysqldump')
    writeFileSync(bin, '#!/bin/sh\nprintf "mysqldump  Ver 8.0.39 for test\\n"\n')
    chmodSync(bin, 0o755)
    const previous = process.env.PATH
    process.env.PATH = `${dir}${delimiter}${previous ?? ''}`
    try {
      await expect(readMysqldumpVersion()).resolves.toContain('8.0.39')
    } finally {
      process.env.PATH = previous
    }
  })
})
