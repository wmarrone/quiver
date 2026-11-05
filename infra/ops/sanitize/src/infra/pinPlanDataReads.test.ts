import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * A pin replaces both task definitions and updates the reaper schedule and the
 * heartbeat alarm. A data source that names one of those is deferred to apply,
 * and the plan guard rejects that read. Managed resources may still name them.
 */
const PIN_CHANGED = [
  'aws_ecs_task_definition.',
  'aws_scheduler_schedule.',
  'aws_cloudwatch_metric_alarm.',
] as const

const sanitizeUrl = new URL('../../../../envs/sanitize/', import.meta.url)

function balanced(text: string, open: number): string {
  let depth = 0
  let quoted = false
  let escape = false
  let comment = false
  for (let index = open; index < text.length; index += 1) {
    const char = text[index]
    if (comment) {
      if (char === '\n') comment = false
      continue
    }
    if (quoted) {
      if (escape) escape = false
      else if (char === '\\') escape = true
      else if (char === '"') quoted = false
      continue
    }
    if (char === '#') {
      comment = true
      continue
    }
    if (char === '/' && text[index + 1] === '/') {
      comment = true
      index += 1
      continue
    }
    if (char === '"') {
      quoted = true
      continue
    }
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return text.slice(open, index + 1)
    }
  }
  throw new Error('unclosed terraform block')
}

/** `data` blocks only. A resource the pin changes may still be named outside one. */
function pinReferencesInDataBlocks(text: string): string[] {
  const hits: string[] = []
  for (const match of text.matchAll(/^data\s+"[^"]+"\s+"[^"]+"\s*\{/gm)) {
    const open = match.index === undefined ? -1 : text.indexOf('{', match.index)
    const block = balanced(text, open)
    const header = match[0].replace(/\s*\{$/, '')
    for (const token of PIN_CHANGED) {
      if (block.includes(token)) hits.push(`${header} ${token}`)
    }
  }
  return hits
}

describe('sanitize pin data reads', () => {
  it('rejects a pin-changed resource inside a data block and ignores the same name on a resource', () => {
    const sample = `
data "aws_iam_policy_document" "bad" {
  resources = [aws_ecs_task_definition.sanitize.family]
}
resource "aws_scheduler_schedule" "reaper" {
  task_definition_arn = aws_ecs_task_definition.sanitize_reaper.arn
}
data "aws_iam_policy_document" "schedule" {
  resources = [aws_scheduler_schedule.reaper.arn]
}
data "aws_iam_policy_document" "alarm" {
  resources = [aws_cloudwatch_metric_alarm.reap_heartbeat.arn]
}
`
    expect(pinReferencesInDataBlocks(sample)).toEqual([
      'data "aws_iam_policy_document" "bad" aws_ecs_task_definition.',
      'data "aws_iam_policy_document" "schedule" aws_scheduler_schedule.',
      'data "aws_iam_policy_document" "alarm" aws_cloudwatch_metric_alarm.',
    ])
  })

  it('finds no pin-changed resource in a sanitize data block', () => {
    const files = readdirSync(sanitizeUrl, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.tf'))
      .map((entry) => entry.name)
      .sort()
    expect(files.length).toBeGreaterThan(0)
    const hits = files.flatMap((file) =>
      pinReferencesInDataBlocks(readFileSync(new URL(file, sanitizeUrl), 'utf8')).map(
        (hit) => `${file} ${hit}`,
      ),
    )
    expect(hits).toEqual([])
  })
})
