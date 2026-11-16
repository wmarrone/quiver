import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { HIMSA_13_LICENSED_SHA256, HIMSA_13_SOURCE_ZIP_SHA256 } from './manifest'

const licensedDir = path.join(__dirname, 'licensed')

const NON_PACK_FILES = new Set(['README.md', '.gitattributes'])

function listPackFiles(dir: string, prefix = ''): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relativePath = prefix.length > 0 ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      found.push(...listPackFiles(path.join(dir, entry.name), relativePath))
    } else if (!NON_PACK_FILES.has(relativePath)) {
      found.push(relativePath)
    }
  }
  return found.sort()
}

function sha256Hex(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

function isOfficeCompanion(relPath: string): boolean {
  return relPath.endsWith('.docx') || relPath.endsWith('.doc')
}

describe('HIMSA 1.3 licensed pack hash pin and file counts (Stage 1)', () => {
  it('matches every pack file under licensed/ two ways against HIMSA_13_LICENSED_SHA256 (QVR-88-AC5)', () => {
    expect(readFileSync(path.join(licensedDir, '.gitattributes'), 'utf8').trim()).toBe('* -text')

    const onDisk = listPackFiles(licensedDir)
    const manifestByPath = new Map<string, string>()
    for (const row of HIMSA_13_LICENSED_SHA256) {
      expect(NON_PACK_FILES.has(row.path), `non-pack file listed: ${row.path}`).toBe(false)
      expect(manifestByPath.has(row.path), `duplicate manifest path: ${row.path}`).toBe(false)
      manifestByPath.set(row.path, row.sha256)
    }

    const unlistedOnDisk = onDisk.filter((relPath) => !manifestByPath.has(relPath))
    expect(unlistedOnDisk).toEqual([])

    const diskSet = new Set(onDisk)
    const missingOnDisk = [...manifestByPath.keys()].filter((relPath) => !diskSet.has(relPath))
    expect(missingOnDisk).toEqual([])

    expect(onDisk).toHaveLength(128)
    expect(HIMSA_13_LICENSED_SHA256).toHaveLength(128)

    const mismatches: string[] = []
    for (const relPath of onDisk) {
      const actual = sha256Hex(path.join(licensedDir, ...relPath.split('/')))
      const expected = manifestByPath.get(relPath)
      if (actual !== expected) {
        mismatches.push(`${relPath}: expected ${expected}, got ${actual}`)
      }
    }
    expect(mismatches).toEqual([])
  })

  it('counts pack files by extension (95 non-Office, 32 .docx, 1 .doc) and checks README substrings for the source archive and ruling ids', () => {
    expect(HIMSA_13_SOURCE_ZIP_SHA256).toMatch(/^[0-9a-f]{64}$/)

    const officeRows = HIMSA_13_LICENSED_SHA256.filter((row) => isOfficeCompanion(row.path))
    const zipMemberRows = HIMSA_13_LICENSED_SHA256.filter((row) => !isOfficeCompanion(row.path))
    expect(zipMemberRows).toHaveLength(95)
    expect(officeRows).toHaveLength(33)
    expect(officeRows.filter((row) => row.path.endsWith('.docx'))).toHaveLength(32)
    expect(officeRows.filter((row) => row.path.endsWith('.doc'))).toHaveLength(1)

    const readme = readFileSync(path.join(licensedDir, 'README.md'), 'utf8')
    expect(readme).toContain('TestAudRecordsJuly9_2027.zip')
    expect(readme).toContain('26,653,379')
    expect(readme).toContain(HIMSA_13_SOURCE_ZIP_SHA256)
    expect(readme).toContain('95')
    expect(readme).toContain('33')
    expect(readme).toContain('3aec083c')
    expect(readme).toContain('7a39c031')
  })
})
