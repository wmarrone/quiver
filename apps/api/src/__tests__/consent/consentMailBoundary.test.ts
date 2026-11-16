import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function consentDir(): string {
  const candidates = [
    join(process.cwd(), 'src/services/consent'),
    join(process.cwd(), 'apps/api/src/services/consent'),
  ]
  const found = candidates.find((dir) => existsSync(dir))
  if (found == null) throw new Error('consent service directory was not found')
  return found
}

describe('consent services do not send mail', () => {
  it('does not import the mail sender', () => {
    const files = readdirSync(consentDir()).filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'),
    )
    const source = files.map((name) => readFileSync(join(consentDir(), name), 'utf8')).join('\n')
    expect(source).not.toContain('WorkflowEmailService')
    expect(source).not.toContain('@aws-sdk/client-ses')
  })
})
