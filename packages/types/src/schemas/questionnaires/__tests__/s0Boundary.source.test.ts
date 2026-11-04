import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const QUESTIONNAIRES = path.resolve(HERE, '../../questionnaires.ts')
const ITEM_TYPES = path.resolve(HERE, '../itemTypes')
const QUESTION_CONTROLS = path.resolve(
  HERE,
  '../../../../../../packages/core-ui/src/components/questionnaire/questionControls.tsx',
)
const QUESTION_CONTROL_MAP = path.resolve(
  HERE,
  '../../../../../../packages/core-ui/src/components/questionnaire/questionControlMap.ts',
)

function sourceFiles(): string[] {
  const files = [QUESTIONNAIRES]
  if (existsSync(QUESTION_CONTROLS)) files.push(QUESTION_CONTROLS)
  if (existsSync(QUESTION_CONTROL_MAP)) files.push(QUESTION_CONTROL_MAP)
  if (existsSync(ITEM_TYPES)) {
    for (const name of readdirSync(ITEM_TYPES)) {
      if (name.endsWith('.ts')) files.push(path.join(ITEM_TYPES, name))
    }
  }
  return files
}

function functionBody(source: string, name: string): string {
  const start = source.indexOf(`function ${name}`)
  expect(start).toBeGreaterThanOrEqual(0)
  const brace = source.indexOf('{', start)
  let depth = 0
  for (let i = brace; i < source.length; i++) {
    const ch = source[i]
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return source.slice(brace, i + 1)
    }
  }
  throw new Error(`unclosed function ${name}`)
}

describe('s0DoesNotReferencePrefillBindings', () => {
  it('does not mention prefill in the registry, schema, or control map', () => {
    const hits = sourceFiles().filter((file) => /\bprefill\b/i.test(readFileSync(file, 'utf8')))
    expect(hits).toEqual([])
  })
})

describe('itemTypeModulesExportAddressablePaths', () => {
  it('exports addressablePaths from each of the seven type modules', () => {
    const typeModules = [
      'boolean.ts',
      'date.ts',
      'freeText.ts',
      'multiSelect.ts',
      'numeric.ts',
      'scale.ts',
      'singleSelect.ts',
    ]
    const missing = typeModules.filter(
      (name) =>
        !/export function addressablePaths\b/.test(
          readFileSync(path.join(ITEM_TYPES, name), 'utf8'),
        ),
    )
    expect(missing).toEqual([])
  })
})

describe('prune stays off validation', () => {
  it('does not call prune inside validateQuestionnaireAnswers or pruneToVisibleAnswers', () => {
    const source = readFileSync(QUESTIONNAIRES, 'utf8')
    expect(functionBody(source, 'validateQuestionnaireAnswers')).not.toContain('prune(')
    expect(functionBody(source, 'pruneToVisibleAnswers')).not.toContain('prune(')
  })
})
