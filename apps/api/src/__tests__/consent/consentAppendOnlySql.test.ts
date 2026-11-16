import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CONSENT_APPEND_ONLY_TABLES,
  CONSENT_PURGE_DB_USER,
  consentDeleteTriggerSql,
  consentUpdateTriggerSql,
} from '@quiver/types/consent-append-only'

const source = readFileSync(
  join(__dirname, '../../migrations/1745645100134-ConsentDocuments.ts'),
  'utf8',
)

function templateOf(name: string): string {
  const start = source.indexOf(`function ${name}`)
  const mark = source.indexOf('return `', start)
  const bodyStart = mark + 'return `'.length
  let end = bodyStart
  while (end < source.length && !(source[end] === '`' && source[end - 1] !== '\\')) end += 1
  return source.slice(bodyStart, end)
}

function expand(template: string, table: string): string {
  return template
    .replaceAll('\\`', '`')
    .replaceAll('${table}', table)
    .replaceAll('${CONSENT_PURGE_DB_USER}', CONSENT_PURGE_DB_USER)
}

describe('applied consent migration', () => {
  it('keeps its historical trigger SQL, and the shared builders match it', () => {
    expect(source).not.toContain('consent-append-only')
    for (const table of CONSENT_APPEND_ONLY_TABLES) {
      expect(source).toContain(`'${table}'`)
      expect(consentUpdateTriggerSql(table)).toBe(expand(templateOf('updateTrigger'), table))
      expect(consentDeleteTriggerSql(table)).toBe(expand(templateOf('deleteTrigger'), table))
    }
  })
})
