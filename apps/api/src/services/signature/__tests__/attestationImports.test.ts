import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = path.resolve(process.cwd(), 'src/services/signature')

describe('attestation service imports', () => {
  it('reads CdrPatient and does not import a CDR writer', () => {
    const files = readdirSync(dir).filter((name) => name.endsWith('.ts'))
    const sources = files.map((name) => readFileSync(path.join(dir, name), 'utf8')).join('\n')
    expect(sources).toContain('CdrPatient')
    expect(sources).not.toMatch(/cdr\/adapters|upsertPatient|sunoPatient|noahEsPatient/)
  })
})
