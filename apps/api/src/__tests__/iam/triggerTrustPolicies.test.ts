import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../../')

function readTf(...parts: string[]): string {
  return readFileSync(path.join(repoRoot, ...parts), 'utf8')
}

function documentBlock(raw: string, name: string): string {
  const start = raw.indexOf(`data "aws_iam_policy_document" "${name}"`)
  expect(start).toBeGreaterThanOrEqual(0)
  const after = raw.slice(start)
  const end = after.search(/\n(?:data |resource |module |output |variable )/)
  return end === -1 ? after : after.slice(0, end)
}

describe('trigger trust policies', () => {
  it('scheduler assume binds SourceAccount and a schedule-group SourceArn, never a per-schedule ARN', () => {
    const raw = readTf('infra/modules/ecs_scheduled_precompute/main.tf')
    const assume = documentBlock(raw, 'scheduler_assume')
    expect(assume).toMatch(/aws:SourceAccount/)
    expect(assume).toMatch(/aws:SourceArn/)
    expect(assume).toMatch(/schedule_group_arn/)
    expect(raw).toMatch(/schedule-group/)
    // AWS forbids scoping a Scheduler execution-role aws:SourceArn to a
    // schedule or schedule name prefix — it must be a schedule group ARN.
    // https://docs.aws.amazon.com/scheduler/latest/UserGuide/cross-service-confused-deputy-prevention.html
    expect(
      raw,
      'aws:SourceArn must be a schedule-group ARN; a per-schedule ARN (schedule/default/<name>) makes AssumeRole fail for every job',
    ).not.toMatch(/:schedule\/(?!group)/)
  })

  it('suno-split EventBridge assume binds SourceAccount and the inbound-created rule', () => {
    const raw = readTf('infra/envs/prod/suno_split.tf')
    const assume = documentBlock(raw, 'suno_split_events_assume')
    expect(assume).toMatch(/aws:SourceAccount/)
    expect(assume).toMatch(/aws:SourceArn/)
    expect(assume).toMatch(/suno_inbound_created/)
    expect(raw).toMatch(/schedule_group_name\s*=\s*"\$\{local\.name_prefix\}-suno-split"/)
  })

  it('sage-publish and suno-split callers each pass a dedicated schedule group', () => {
    const sage = readTf('infra/envs/prod/sage_publish.tf')
    expect(sage).toMatch(/schedule_group_name\s*=\s*"\$\{local\.name_prefix\}-sage-publish"/)
    expect(sage).toMatch(/TargetErrorCount/)
    const split = readTf('infra/envs/prod/suno_split.tf')
    expect(split).toMatch(/FailedInvocations/)
    expect(split).toMatch(/TargetErrorCount/)
  })
})
