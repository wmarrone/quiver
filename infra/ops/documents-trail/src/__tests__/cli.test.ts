import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../cli'
import { appendDocumentsGetObjectSelectors, type EventSelectorDocument } from '../selectors'

const DOCS = 'docs-object/'
const PACK = 'pack-object/'

function management(): EventSelectorDocument {
  return {
    AdvancedEventSelectors: [
      { FieldSelectors: [{ Field: 'eventCategory', Equals: ['Management'] }] },
      {
        FieldSelectors: [
          { Field: 'eventCategory', Equals: ['Data'] },
          { Field: 'resources.type', Equals: ['AWS::S3::Object'] },
          { Field: 'resources.ARN', StartsWith: [PACK] },
        ],
      },
    ],
  }
}

describe('selector check command', () => {
  it('prints pass or fail codes and does not echo prefixes', () => {
    const baseline = management()
    const appended = appendDocumentsGetObjectSelectors(baseline, [DOCS])
    expect(appended.ok).toBe(true)
    if (!appended.ok) return
    const files = new Map<string, string>([
      ['live.json', JSON.stringify(appended.merged)],
      ['baseline.json', JSON.stringify(baseline)],
    ])
    const lines: string[] = []
    const code = main(
      [
        'check',
        '--live',
        'live.json',
        '--baseline',
        'baseline.json',
        '--documents-prefix',
        DOCS,
        '--pack-prefix',
        PACK,
      ],
      {
        read: (path) => {
          const text = files.get(path)
          if (text == null) throw new Error('missing')
          return text
        },
        write: (line) => lines.push(line),
      },
    )
    expect(code).toBe(0)
    expect(lines).toEqual(['pass'])
    expect(lines.join('\n')).not.toContain(DOCS)
    expect(lines.join('\n')).not.toContain(PACK)

    const missing: string[] = []
    const failed = main(
      [
        'check',
        '--live',
        'baseline.json',
        '--baseline',
        'baseline.json',
        '--documents-prefix',
        DOCS,
        '--pack-prefix',
        PACK,
      ],
      {
        read: (path) => files.get(path) ?? '',
        write: (line) => missing.push(line),
      },
    )
    expect(failed).toBe(1)
    expect(missing).toEqual(['fail documents-get-object-missing'])
    expect(missing.join('\n')).not.toContain(DOCS)
  })

  it('fails closed on a bad invocation without repeating the arguments', () => {
    const lines: string[] = []
    const code = main(['check', '--live', 'nope.json'], {
      read: () => {
        throw new Error('nope.json')
      },
      write: (line) => lines.push(line),
    })
    expect(code).toBe(1)
    expect(lines).toEqual(['fail usage'])
    expect(lines.join('\n')).not.toContain('nope.json')
  })

  it('reads selector files and still prints only the code', () => {
    const dir = mkdtempSync(join(tmpdir(), 'documents-trail-'))
    const baseline = management()
    const appended = appendDocumentsGetObjectSelectors(baseline, [DOCS])
    if (!appended.ok) throw new Error('append')
    writeFileSync(join(dir, 'live.json'), JSON.stringify(appended.merged))
    writeFileSync(join(dir, 'baseline.json'), JSON.stringify(baseline))
    const lines: string[] = []
    const code = main(
      [
        'check',
        '--live',
        join(dir, 'live.json'),
        '--baseline',
        join(dir, 'baseline.json'),
        '--documents-prefix',
        DOCS,
        '--pack-prefix',
        PACK,
      ],
      {
        read: (path) => readFileSync(path, 'utf8'),
        write: (line) => lines.push(line),
      },
    )
    expect(code).toBe(0)
    expect(lines).toEqual(['pass'])
  })
})
