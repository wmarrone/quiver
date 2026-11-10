import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../../../../infra/modules/observability/main.tf',
  ),
  'utf8',
)

function block(type: string, name: string): string {
  const marker = `resource "${type}" "${name}"`
  const start = source.indexOf(marker)
  expect(start, marker).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i += 1) {
    const char = source[i]
    if (char === '{') depth += 1
    if (char === '}') {
      depth -= 1
      if (depth === 0) return source.slice(start, i + 1)
    }
  }
  throw new Error(`unclosed ${marker}`)
}

function expectOncallAlarm(name: string, metric: string): void {
  const alarm = block('aws_cloudwatch_metric_alarm', name)
  expect(alarm).toMatch(new RegExp(`metric_name\\s+=\\s+"${metric}"`))
  expect(alarm).toMatch(/statistic\s+=\s+"Sum"/)
  expect(alarm).toMatch(/period\s+=\s+300/)
  expect(alarm).not.toMatch(/period\s+=\s+3600/)
  expect(alarm).toMatch(/threshold\s+=\s+1/)
  expect(alarm).toContain('alarm_actions = [aws_sns_topic.oncall.arn]')
  expect(alarm).toContain('ok_actions    = [aws_sns_topic.oncall.arn]')
  expect(alarm).not.toContain('aws_sns_topic.pager')
}

describe('NOAH ES webhook drop alarm', () => {
  it('filters the API log group only and alarms on one drop within five minutes', () => {
    const dropped = block('aws_cloudwatch_log_metric_filter', 'noah_es_webhook_dropped')
    const skipped = block('aws_cloudwatch_log_metric_filter', 'noah_es_webhook_skipped')
    for (const filter of [dropped, skipped]) {
      expect(filter).toContain('log_group_name = aws_cloudwatch_log_group.api.name')
      expect(filter).not.toContain('aws_cloudwatch_log_group.work_queue.name')
      expect(filter).toMatch(/name\s+=\s+"NoahEsWebhookDrop"/)
      expect(filter).toContain('namespace = "Quiver/${var.env}"')
    }
    expect(dropped).toContain('[noah-es] webhook dropped')
    expect(skipped).toContain('[noah-es] webhook skipped')
    expectOncallAlarm('noah_es_webhook_drop', 'NoahEsWebhookDrop')
    expect(source).not.toContain('noah_es_webhook_dropped_work_queue')
    expect(source).not.toContain('noah_es_webhook_skipped_work_queue')
  })
})

describe('NOAH ES forbidden breaker alarm', () => {
  it('filters the API and work-queue logs and alarms within five minutes', () => {
    const api = block('aws_cloudwatch_log_metric_filter', 'noah_es_forbidden_breaker_api')
    const workQueue = block(
      'aws_cloudwatch_log_metric_filter',
      'noah_es_forbidden_breaker_work_queue',
    )
    expect(api).toContain('log_group_name = aws_cloudwatch_log_group.api.name')
    expect(workQueue).toContain('log_group_name = aws_cloudwatch_log_group.work_queue.name')
    for (const filter of [api, workQueue]) {
      expect(filter).toContain('[noah-es] event fetch forbidden breaker')
      expect(filter).toMatch(/name\s+=\s+"NoahEsForbiddenBreaker"/)
    }
    expectOncallAlarm('noah_es_forbidden_breaker', 'NoahEsForbiddenBreaker')
  })
})
