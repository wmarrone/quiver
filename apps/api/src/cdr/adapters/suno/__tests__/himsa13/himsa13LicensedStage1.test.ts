import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { HIMSA_13_LICENSED_SHA256 } from './manifest'

const repoRoot = path.resolve(__dirname, '../../../../../../../..')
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

describe('HIMSA 1.3 licensed pack integrity and ownership (Stage 1)', () => {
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

  it('keeps the ingest-guard All_Records.nhax pin synced to HIMSA_13_LICENSED_SHA256', () => {
    const guardScript = readFileSync(path.join(repoRoot, '.github/scripts/ingest-guard.sh'), 'utf8')
    const pathMatch = guardScript.match(/^PINNED_PATH='([^']+)'$/m)
    const shaMatch = guardScript.match(/^PINNED_SHA256='([^']+)'$/m)
    expect(pathMatch?.[1]).toBe(
      'apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/All_Records.nhax',
    )
    const manifestEntry = HIMSA_13_LICENSED_SHA256.find((row) => row.path === 'All_Records.nhax')
    expect(manifestEntry).toBeDefined()
    expect(shaMatch?.[1]).toBe(manifestEntry?.sha256)
  })

  it('requires the dedicated CODEOWNERS line for himsa13/licensed/ (QVR-88-AC4)', () => {
    const codeowners = readFileSync(path.join(repoRoot, '.github/CODEOWNERS'), 'utf8')
    const lines = codeowners.split(/\r?\n/).map((line) => line.trim())
    expect(lines).toContain(
      'apps/api/src/cdr/adapters/suno/__tests__/himsa13/licensed/ @mark-arrowaud',
    )
  })
})
