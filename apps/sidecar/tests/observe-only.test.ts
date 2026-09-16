import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function srcFiles(): string[] {
  const dir = path.join(process.cwd(), 'src')
  return readdirSync(dir)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => path.join(dir, name))
}

function joinedSource(): string {
  return srcFiles()
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n')
}

describe('observe-only (Mark)', () => {
  it('does not click, fill, submit, or dispatch into the EHR', () => {
    const source = joinedSource()
    expect(source).not.toContain('.cli' + 'ck(')
    expect(source).not.toContain('.sub' + 'mit(')
    expect(source).not.toContain('request' + 'Submit')
    expect(source).not.toContain('dispatch' + 'Event')
    expect(source).not.toContain('.val' + 'ue')
  })
})
