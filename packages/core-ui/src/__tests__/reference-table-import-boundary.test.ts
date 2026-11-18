import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')

/**
 * Browser offset allowlist (BH75P-7).
 * Deleted to empty in this change because AC19(d) removed `THIRD_OCTAVE_RETSPL`
 * from `asi-count-the-dots.ts` and moved dot placement onto server dB HL coordinates.
 */
const ALLOWLISTED_BROWSER_OFFSET_FILES = new Set<string>([])

function collectSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    if (
      entry === '__tests__' ||
      entry === 'node_modules' ||
      entry === 'dist' ||
      entry === 'coverage'
    ) {
      continue
    }
    const full = path.join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      out.push(...collectSourceFiles(full))
      continue
    }
    if (!/\.(ts|tsx|js|mjs|cjs)$/.test(entry)) continue
    if (/\.(test|spec)\.(ts|tsx|js|mjs|cjs)$/.test(entry)) continue
    out.push(full)
  }
  return out
}

const REFERENCE_MAP_PATTERNS = [
  /\bsplConversion\b/,
  /\bTHIRD_OCTAVE_RETSPL\b/,
  /\bretsplForFrequency\b/,
  /\bSII_RETSPL_DB\b/,
  /\bSII_THIRD_OCTAVE_RETSPL\b/,
  /\bRETSPL\s*[:=]\s*[[{]/i,
]

describe('core-ui reference table boundary', () => {
  it('QVR-75-AC10: holds no conversion reference table', () => {
    const coreUiSrc = path.join(repoRoot, 'packages/core-ui/src')
    const offenders: string[] = []
    for (const file of collectSourceFiles(coreUiSrc)) {
      const contents = readFileSync(file, 'utf8')
      if (contents.includes('splConversion') || contents.includes('loadAudgReferenceTable')) {
        offenders.push(path.relative(repoRoot, file).replace(/\\/g, '/'))
      }
    }
    expect(offenders).toEqual([])
  })

  it('QVR-75-AC10: only the allowlisted browser offset copy exists', () => {
    const roots = [path.join(repoRoot, 'packages/core-ui/src'), path.join(repoRoot, 'apps/web/src')]
    const offenders: string[] = []
    for (const root of roots) {
      for (const file of collectSourceFiles(root)) {
        const rel = path.relative(repoRoot, file).replace(/\\/g, '/')
        const contents = readFileSync(file, 'utf8')
        const hasMap = REFERENCE_MAP_PATTERNS.some((re) => re.test(contents))
        if (hasMap && !ALLOWLISTED_BROWSER_OFFSET_FILES.has(rel)) {
          offenders.push(rel)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('QVR-75-AC19: no browser reference table', () => {
    expect(ALLOWLISTED_BROWSER_OFFSET_FILES.size).toBe(0)
    const roots = [path.join(repoRoot, 'packages/core-ui/src'), path.join(repoRoot, 'apps/web/src')]
    const offenders: string[] = []
    for (const root of roots) {
      for (const file of collectSourceFiles(root)) {
        const rel = path.relative(repoRoot, file).replace(/\\/g, '/')
        const contents = readFileSync(file, 'utf8')
        if (REFERENCE_MAP_PATTERNS.some((re) => re.test(contents))) {
          offenders.push(rel)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
