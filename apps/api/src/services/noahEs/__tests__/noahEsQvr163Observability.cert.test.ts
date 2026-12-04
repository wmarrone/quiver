import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../../..')

const observabilityMainTf = readFileSync(
  path.join(repoRoot, 'infra/modules/observability/main.tf'),
  'utf8',
)
const observabilityVarsTf = readFileSync(
  path.join(repoRoot, 'infra/modules/observability/variables.tf'),
  'utf8',
)
const prodObservabilityTf = readFileSync(
  path.join(repoRoot, 'infra/envs/prod/observability.tf'),
  'utf8',
)
const testObservabilityTf = readFileSync(
  path.join(repoRoot, 'infra/envs/test/observability.tf'),
  'utf8',
)
const securityAuditMainTf = readFileSync(
  path.join(repoRoot, 'infra/security-audit/main.tf'),
  'utf8',
)

const EXPECTED_AUDIT_ALARM_PERIOD = 300
const EXPECTED_LIVENESS_ALARM_PERIOD = 3600
const EVENT_AUDIT_METRIC_NAME = 'NoahEsEventAuditFailed'
const EVENT_AUDIT_ALARM_NAME = 'noah_es_event_audit_failed'
const HARVEST_AUDIT_METRIC_NAME = 'NoahEsHarvestAuditFailed'
const HARVEST_AUDIT_ALARM_NAME = 'noah_es_harvest_audit_failed'
const EVENT_AUDIT_PHRASE = 'NOAH ES event audit failed'
const HARVEST_AUDIT_PHRASE = 'NOAH ES harvest audit failed'

function block(source: string, kind: 'resource' | 'data', type: string, name: string): string {
  const marker = `${kind} "${type}" "${name}"`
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

describe('QVR-163 NOAH ES event & harvest audit failure observability', () => {
  it('defines the shared audit alarm period constant in observability/main.tf', () => {
    expect(observabilityMainTf).toMatch(
      new RegExp(`noah_es_audit_alarm_period\\s*=\\s*${EXPECTED_AUDIT_ALARM_PERIOD}`),
    )
  })

  it('filters API and work-queue log groups for event audit failures and alarms via oncall', () => {
    const api = block(
      observabilityMainTf,
      'resource',
      'aws_cloudwatch_log_metric_filter',
      'noah_es_event_audit_failed_api',
    )
    const workQueue = block(
      observabilityMainTf,
      'resource',
      'aws_cloudwatch_log_metric_filter',
      'noah_es_event_audit_failed_work_queue',
    )
    expect(api).toContain('log_group_name = aws_cloudwatch_log_group.api.name')
    expect(workQueue).toContain('log_group_name = aws_cloudwatch_log_group.work_queue.name')
    for (const filter of [api, workQueue]) {
      expect(filter).toContain(`\\"${EVENT_AUDIT_PHRASE}\\"`)
      expect(filter).toMatch(new RegExp(`name\\s+=\\s+"${EVENT_AUDIT_METRIC_NAME}"`))
      expect(filter).toContain('namespace = "Quiver/${var.env}"')
      expect(filter).toMatch(/value\s+=\s+"1"/)
      expect(filter).not.toContain('dimensions')
    }

    const alarm = block(
      observabilityMainTf,
      'resource',
      'aws_cloudwatch_metric_alarm',
      EVENT_AUDIT_ALARM_NAME,
    )
    expect(alarm).toMatch(new RegExp(`metric_name\\s+=\\s+"${EVENT_AUDIT_METRIC_NAME}"`))
    expect(alarm).toMatch(/statistic\s+=\s+"Sum"/)
    expect(alarm).toMatch(/period\s+=\s+local\.noah_es_audit_alarm_period/)
    expect(alarm).toMatch(/evaluation_periods\s+=\s+1/)
    expect(alarm).toMatch(/datapoints_to_alarm\s+=\s+1/)
    expect(alarm).toMatch(/threshold\s+=\s+1/)
    expect(alarm).toMatch(/comparison_operator\s+=\s+"GreaterThanOrEqualToThreshold"/)
    expect(alarm).toMatch(/treat_missing_data\s+=\s+"notBreaching"/)
    expect(alarm).toMatch(/actions_enabled\s+=\s+true/)
    expect(alarm).toMatch(/alarm_actions\s+=\s+\[aws_sns_topic\.oncall\.arn\]/)
    expect(alarm).toMatch(/ok_actions\s+=\s+\[aws_sns_topic\.oncall\.arn\]/)
  })

  it('filters API and work-queue log groups for harvest audit failures and alarms via oncall', () => {
    const api = block(
      observabilityMainTf,
      'resource',
      'aws_cloudwatch_log_metric_filter',
      'noah_es_harvest_audit_failed_api',
    )
    const workQueue = block(
      observabilityMainTf,
      'resource',
      'aws_cloudwatch_log_metric_filter',
      'noah_es_harvest_audit_failed_work_queue',
    )
    expect(api).toContain('log_group_name = aws_cloudwatch_log_group.api.name')
    expect(workQueue).toContain('log_group_name = aws_cloudwatch_log_group.work_queue.name')
    for (const filter of [api, workQueue]) {
      expect(filter).toContain(`\\"${HARVEST_AUDIT_PHRASE}\\"`)
      expect(filter).toMatch(new RegExp(`name\\s+=\\s+"${HARVEST_AUDIT_METRIC_NAME}"`))
      expect(filter).toContain('namespace = "Quiver/${var.env}"')
      expect(filter).toMatch(/value\s+=\s+"1"/)
    }

    const alarm = block(
      observabilityMainTf,
      'resource',
      'aws_cloudwatch_metric_alarm',
      HARVEST_AUDIT_ALARM_NAME,
    )
    expect(alarm).toMatch(new RegExp(`metric_name\\s+=\\s+"${HARVEST_AUDIT_METRIC_NAME}"`))
    expect(alarm).toMatch(/period\s+=\s+local\.noah_es_audit_alarm_period/)
    expect(alarm).toMatch(/threshold\s+=\s+1/)
    expect(alarm).toMatch(/treat_missing_data\s+=\s+"notBreaching"/)
    expect(alarm).toMatch(/actions_enabled\s+=\s+true/)
    expect(alarm).toMatch(/alarm_actions\s+=\s+\[aws_sns_topic\.oncall\.arn\]/)
    expect(alarm).toMatch(/ok_actions\s+=\s+\[aws_sns_topic\.oncall\.arn\]/)
  })

  it('defines gated API and work-queue log liveness alarms (breaching) enabled in prod only', () => {
    expect(observabilityVarsTf).toContain('variable "enable_log_liveness_alarms"')
    expect(observabilityVarsTf).toMatch(/default\s+=\s+false/)
    expect(prodObservabilityTf).toMatch(/enable_log_liveness_alarms\s+=\s+true/)
    expect(testObservabilityTf).not.toMatch(/enable_log_liveness_alarms\s+=\s+true/)

    for (const [alarmName, logGroup] of [
      ['api_log_liveness', 'aws_cloudwatch_log_group.api.name'],
      ['work_queue_log_liveness', 'aws_cloudwatch_log_group.work_queue.name'],
    ] as const) {
      const alarm = block(observabilityMainTf, 'resource', 'aws_cloudwatch_metric_alarm', alarmName)
      expect(alarm).toMatch(/count\s+=\s+var\.enable_log_liveness_alarms \? 1 : 0/)
      expect(alarm).toMatch(/namespace\s+=\s+"AWS\/Logs"/)
      expect(alarm).toMatch(/metric_name\s+=\s+"IncomingLogEvents"/)
      expect(alarm).toContain(`LogGroupName = ${logGroup}`)
      expect(alarm).toMatch(new RegExp(`period\\s+=\\s+${EXPECTED_LIVENESS_ALARM_PERIOD}`))
      expect(alarm).toMatch(/evaluation_periods\s+=\s+1/)
      expect(alarm).toMatch(/threshold\s+=\s+1/)
      expect(alarm).toMatch(/comparison_operator\s+=\s+"LessThanThreshold"/)
      expect(alarm).toMatch(/treat_missing_data\s+=\s+"breaching"/)
      expect(alarm).toMatch(/actions_enabled\s+=\s+true/)
      expect(alarm).toMatch(/alarm_actions\s+=\s+\[aws_sns_topic\.oncall\.arn\]/)
    }
  })

  it('wires the CloudTrail tamper EventBridge rule, complete SNS topic policy, and central CMK grant', () => {
    const rule = block(
      observabilityMainTf,
      'resource',
      'aws_cloudwatch_event_rule',
      'noah_es_audit_alarm_tamper',
    )
    expect(rule).toContain('monitoring.amazonaws.com')
    expect(rule).toContain('DisableAlarmActions')
    expect(rule).toContain('DeleteAlarms')
    expect(rule).toContain('PutMetricAlarm')
    expect(observabilityMainTf).toContain(
      `aws_cloudwatch_metric_alarm.${EVENT_AUDIT_ALARM_NAME}.alarm_name`,
    )
    expect(observabilityMainTf).toContain(
      `aws_cloudwatch_metric_alarm.${HARVEST_AUDIT_ALARM_NAME}.alarm_name`,
    )
    expect(observabilityMainTf).toContain(
      'aws_cloudwatch_metric_alarm.api_log_liveness[*].alarm_name',
    )
    expect(observabilityMainTf).toContain(
      'aws_cloudwatch_metric_alarm.work_queue_log_liveness[*].alarm_name',
    )

    const filterRule = block(
      observabilityMainTf,
      'resource',
      'aws_cloudwatch_event_rule',
      'noah_es_audit_filter_tamper',
    )
    expect(filterRule).toContain('logs.amazonaws.com')
    expect(filterRule).toContain('PutMetricFilter')
    expect(filterRule).toContain('DeleteMetricFilter')
    expect(observabilityMainTf).toContain(
      'aws_cloudwatch_log_metric_filter.noah_es_event_audit_failed_api.name',
    )
    expect(observabilityMainTf).toContain(
      'aws_cloudwatch_log_metric_filter.noah_es_event_audit_failed_work_queue.name',
    )
    expect(observabilityMainTf).toContain(
      'aws_cloudwatch_log_metric_filter.noah_es_harvest_audit_failed_api.name',
    )
    expect(observabilityMainTf).toContain(
      'aws_cloudwatch_log_metric_filter.noah_es_harvest_audit_failed_work_queue.name',
    )

    const target = block(
      observabilityMainTf,
      'resource',
      'aws_cloudwatch_event_target',
      'noah_es_audit_alarm_tamper_oncall',
    )
    expect(target).toContain('arn       = aws_sns_topic.oncall.arn')

    const filterTarget = block(
      observabilityMainTf,
      'resource',
      'aws_cloudwatch_event_target',
      'noah_es_audit_filter_tamper_oncall',
    )
    expect(filterTarget).toContain('arn       = aws_sns_topic.oncall.arn')

    const policyDoc = block(
      observabilityMainTf,
      'data',
      'aws_iam_policy_document',
      'oncall_topic_policy',
    )
    expect(policyDoc).toContain('DefaultAccountOwner')
    expect(policyDoc).toContain('AllowCloudWatchAlarmsPublish')
    expect(policyDoc).toContain('AllowEventBridgeTamperPublish')
    expect(policyDoc).toContain('events.amazonaws.com')
    expect(policyDoc).toContain('aws:SourceArn')

    const topicPolicy = block(observabilityMainTf, 'resource', 'aws_sns_topic_policy', 'oncall')
    expect(topicPolicy).toContain('arn    = aws_sns_topic.oncall.arn')

    expect(securityAuditMainTf).toContain('AllowEventBridgeEncryptSnsForWorkloadAccounts')
    expect(securityAuditMainTf).toContain('events.amazonaws.com')
  })

  it('routes all event and harvest audit-failure sites through appendNoahEsAuditFailOpen with no direct console.error', () => {
    const wrapperSource = readFileSync(
      path.join(repoRoot, 'apps/api/src/services/noahEs/noahEsAuditFailureLog.ts'),
      'utf8',
    )
    expect(wrapperSource).toContain(`'${EVENT_AUDIT_PHRASE}'`)
    expect(wrapperSource).toContain(`'${HARVEST_AUDIT_PHRASE}'`)
    for (const requiredField of [
      'action',
      'resourceType',
      'resourceId',
      'actorOrgId',
      'outcome',
      'noahEsEventId',
      'requestId',
      'errorName',
    ]) {
      expect(wrapperSource).toContain(requiredField)
    }

    const serviceFiles = [
      'apps/api/src/services/noahEs/noahEsEventDrain.ts',
      'apps/api/src/services/noahEs/noahEsLifecycleWriter.ts',
      'apps/api/src/services/noahEs/NoahEsHarvestService.ts',
    ]
    for (const relPath of serviceFiles) {
      const content = readFileSync(path.join(repoRoot, relPath), 'utf8')
      expect(content, `${relPath} should use appendNoahEsAuditFailOpen`).toContain(
        'appendNoahEsAuditFailOpen',
      )
      expect(
        content,
        `${relPath} must not call console.error directly with event audit phrase`,
      ).not.toContain(EVENT_AUDIT_PHRASE)
      expect(
        content,
        `${relPath} must not call console.error directly with harvest audit phrase`,
      ).not.toContain(HARVEST_AUDIT_PHRASE)
    }
  })
})
