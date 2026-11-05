import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { formatDefaultAnswer } from '../schemas/questionnaires/itemTypes/formatDefaultAnswer.js'
import { questionnaireCsvCell } from '../schemas/questionnaires/plainText.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')

function filesUnder(root: string): string[] {
  const absolute = path.join(REPO, root)
  const found: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name)
      if (statSync(full).isDirectory()) walk(full)
      else found.push(full)
    }
  }
  walk(absolute)
  return found
}

describe('questionnaireCsvCell', () => {
  it('spreadsheetFormulaPrefixNeutralizes', () => {
    for (const lead of ['', ' ', '\t']) {
      for (const formula of ['=1+1', '+1', '-1', '@cmd']) {
        expect(questionnaireCsvCell(`${lead}${formula}`)).toBe(`'${lead}${formula}`)
      }
    }
    for (const lead of ['\r', '\n']) {
      for (const formula of ['=1+1', '+1', '-1', '@cmd']) {
        expect(questionnaireCsvCell(`${lead}${formula}`)).toBe(`"'${lead}${formula}"`)
      }
    }
    expect(questionnaireCsvCell('＝1+1')).toBe("'=1+1")
    expect(questionnaireCsvCell('\t＝1+1')).toBe("'\t=1+1")
    expect(questionnaireCsvCell('\r＝1+1')).toBe(`"'\r=1+1"`)
    expect(questionnaireCsvCell('say "hi", friend')).toBe('"say ""hi"", friend"')
    expect(questionnaireCsvCell('=1,2')).toBe(`"'=1,2"`)
    expect(questionnaireCsvCell('hello')).toBe('hello')
    expect(formatDefaultAnswer('=1+1')).toBe('=1+1')
  })

  it('questionnaireCsvExportMustCallHelper', () => {
    const roots = [
      'apps/api/src/services/questionnaires',
      'apps/api/src/services/guest',
      'apps/api/src/routes/questionnaires.ts',
      'apps/api/src/routes/guest.ts',
      'apps/web/src/routes/admin/questionnaires',
      'packages/core-ui/src/components/questionnaire',
      'packages/types/src/schemas/questionnaires',
      'packages/api-client/src/questionnaires.ts',
      'apps/care/src',
    ]
    const tokens = ['text/csv', 'buildCsv(', 'toCsv(']
    const offenders: string[] = []
    for (const root of roots) {
      const absolute = path.join(REPO, root)
      const files = statSync(absolute).isDirectory() ? filesUnder(root) : [absolute]
      for (const file of files) {
        const source = readFileSync(file, 'utf8')
        if (!tokens.some((token) => source.includes(token))) continue
        if (!source.includes('questionnaireCsvCell')) offenders.push(path.relative(REPO, file))
      }
    }
    expect(offenders).toEqual([])
  })
})
