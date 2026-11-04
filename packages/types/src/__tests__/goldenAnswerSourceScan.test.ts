import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Row 8.1. This scanner is not one of the files it reads, so its pattern
 * list cannot match itself. `fs` is matched as an import (`from 'fs'` /
 * `from 'node:fs'`), not as a case-insensitive substring (`cutoffs`).
 *
 * Beside the two named golden files means: every test in the scoring
 * directory, and any types test that references a questionnaire fixture,
 * schema, or score function. Other types tests stay out of this scan.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url))
const TYPES_TESTS = HERE
const SCORING_TESTS = path.resolve(
  HERE,
  '../../../../apps/api/src/services/questionnaires/__tests__',
)
const SCANNER_FILE = 'goldenAnswerSourceScan.test.ts'
const NAMED = [
  path.join(TYPES_TESTS, 'questionnaires.schema.test.ts'),
  path.join(SCORING_TESTS, 'scoring.test.ts'),
]

const GOLDEN_MARKERS = [
  'questionnaireSchema',
  'validateQuestionnaireAnswers',
  'TEST_ALL_TYPES_QUESTIONNAIRE',
  'THI_QUESTIONNAIRE',
  'DHI_QUESTIONNAIRE',
  'MINI_COG_QUESTIONNAIRE',
  'CLINIC_PERSONA_QUESTIONNAIRE',
  'computeScores',
]

const FORBIDDEN: Array<{ label: string; pattern: RegExp }> = [
  { label: "from 'fs' or from 'node:fs'", pattern: /from\s+['"](?:node:)?fs(?:\/[^'"]*)?['"]/ },
  { label: 'require(', pattern: /require\s*\(/ },
  { label: 'json import', pattern: /(?:from\s+|import\s+)['"][^'"]+\.json['"]/ },
  { label: 'readFile', pattern: /readFile/i },
  { label: 'fetch(', pattern: /fetch\s*\(/ },
  { label: '_sandbox', pattern: /_sandbox/i },
  { label: '_localdata', pattern: /_localdata/i },
  { label: '.captures', pattern: /\.captures/i },
  { label: 'noah', pattern: /\bnoah\b/i },
]

function testsIn(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.test.ts') || name.endsWith('.test.tsx'))
    .filter((name) => name !== SCANNER_FILE)
    .map((name) => path.join(dir, name))
}

function goldenFiles(): string[] {
  const files = new Set<string>(NAMED)
  for (const file of testsIn(SCORING_TESTS)) files.add(file)
  for (const file of testsIn(TYPES_TESTS)) {
    const text = readFileSync(file, 'utf8')
    if (GOLDEN_MARKERS.some((marker) => text.includes(marker))) files.add(file)
  }
  return [...files]
}

describe('goldenAnswerTestsDoNotLoadExternalAnswers', () => {
  it('scans questionnaire golden tests for external answer loads', () => {
    const files = goldenFiles()
    expect(files.some((file) => file.endsWith('questionnaires.schema.test.ts'))).toBe(true)
    expect(files.some((file) => file.endsWith('scoring.test.ts'))).toBe(true)
    const hits: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      for (const rule of FORBIDDEN) {
        if (rule.pattern.test(text)) {
          hits.push(`${path.basename(file)} matched ${rule.label}`)
        }
      }
    }
    expect(hits).toEqual([])
  })
})
