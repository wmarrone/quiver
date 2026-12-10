import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// __tests__ → operatorDocs → src → api → apps → repo root
const repoRoot = path.resolve(__dirname, '../../../../../')

const OPERATIONS = 'docs/noah-es-connection-operations.md'
const SERVED_OPERATIONS = 'apps/api/content/operator-docs/noah-es-connection-operations.md'
const ARCHITECTURE = 'docs/noah-es-architecture.md'
const ADR = 'docs/adr/0015-noah-es-webhook-event-receiver.md'

const ALARMS = ['NoahEsWebhookDrop', 'NoahEsForbiddenBreaker'] as const

const RUNBOOK_PARTS = ['What fired', 'Likely causes', 'What to check', 'Who acts'] as const

/** Phrases that claim US registration is waiting on HIMSA. The merge-payload sentence is a different claim and is not in this list. */
const STALE_HIMSA_PHRASES = [
  'US registration waits on HIMSA',
  "pending HIMSA's written confirmation",
  'until HIMSA confirms the US API host',
  'HIMSA has not confirmed the US API host',
  'US registration stays off until HIMSA',
] as const

function readRepo(relativePath: string): string {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8')
}

function alarmSection(markdown: string, alarm: string): string {
  const lines = markdown.split('\n')
  const start = lines.findIndex((line) => line.startsWith('### ') && line.includes(alarm))
  expect(start, `${alarm} section`).toBeGreaterThanOrEqual(0)
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^#{2,3} /.test(lines[i])) {
      end = i
      break
    }
  }
  return lines.slice(start, end).join('\n')
}

describe('NOAH ES webhook alarm runbook', () => {
  it('names both alarms and keeps the four runbook parts on each', () => {
    for (const relativePath of [OPERATIONS, SERVED_OPERATIONS]) {
      const markdown = readRepo(relativePath)
      for (const alarm of ALARMS) {
        expect(markdown, relativePath).toContain(alarm)
        const section = alarmSection(markdown, alarm)
        for (const part of RUNBOOK_PARTS) {
          expect(section, `${relativePath} ${alarm}`).toMatch(new RegExp(`^#### ${part}$`, 'm'))
        }
      }
    }
  })

  it('does not bring back the US-registration wait-on-HIMSA phrases', () => {
    for (const relativePath of [OPERATIONS, SERVED_OPERATIONS, ARCHITECTURE, ADR]) {
      const markdown = readRepo(relativePath)
      for (const phrase of STALE_HIMSA_PHRASES) {
        expect(markdown, `${relativePath} still has "${phrase}"`).not.toContain(phrase)
      }
    }
  })
})
