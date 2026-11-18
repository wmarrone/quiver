import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../../')

describe('NOAH ES parse-rejected alarm', () => {
  it('filters the API, work-queue, and harvest logs and alarms like the harvest failure alarm', () => {
    const terraform = readFileSync(
      path.join(repoRoot, 'infra/modules/observability/main.tf'),
      'utf8',
    )
    const api = terraform.indexOf(
      'resource "aws_cloudwatch_log_metric_filter" "noah_es_parse_rejected_api"',
    )
    const queue = terraform.indexOf(
      'resource "aws_cloudwatch_log_metric_filter" "noah_es_parse_rejected_work_queue"',
    )
    const harvest = terraform.indexOf(
      'resource "aws_cloudwatch_log_metric_filter" "noah_es_parse_rejected_cdr_harvest"',
    )
    const alarm = terraform.indexOf(
      'resource "aws_cloudwatch_metric_alarm" "noah_es_parse_rejected"',
    )
    expect(api).toBeGreaterThan(0)
    expect(queue).toBeGreaterThan(api)
    expect(harvest).toBeGreaterThan(queue)
    expect(alarm).toBeGreaterThan(harvest)
    const apiBlock = terraform.slice(api, queue)
    const queueBlock = terraform.slice(queue, harvest)
    const harvestBlock = terraform.slice(harvest, alarm)
    const alarmBlock = terraform.slice(alarm, terraform.indexOf('# ADR-0008', alarm))
    expect(apiBlock).toContain('aws_cloudwatch_log_group.api.name')
    expect(queueBlock).toContain('aws_cloudwatch_log_group.work_queue.name')
    expect(harvestBlock).toContain('aws_cloudwatch_log_group.cdr_harvest.name')
    expect(apiBlock).toContain('\\"[noah-es] parse_rejected\\"')
    expect(queueBlock).toContain('\\"[noah-es] parse_rejected\\"')
    expect(harvestBlock).toContain('\\"[noah-es] parse_rejected\\"')
    expect(apiBlock).toContain('name      = "NoahEsParseRejected"')
    expect(queueBlock).toContain('name      = "NoahEsParseRejected"')
    expect(harvestBlock).toContain('name      = "NoahEsParseRejected"')
    expect(alarmBlock).toContain('period              = 1800')
    expect(alarmBlock).toContain('threshold           = 1')
    expect(alarmBlock).toContain('statistic           = "Sum"')
    expect(alarmBlock).toContain('treat_missing_data  = "notBreaching"')
    expect(alarmBlock).toContain('alarm_actions = [aws_sns_topic.oncall.arn]')
    expect(alarmBlock).toContain('ok_actions    = [aws_sns_topic.oncall.arn]')
    expect(alarmBlock).not.toContain('log_group_name')
  })
})
