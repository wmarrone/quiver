import { describe, expect, it } from 'vitest'
import { bracketValues, read, sanitizeDir, statementBlocks } from '../testSetup/tfText.js'

// QVR-256 slice 6 (BH256R-4, BH256R-5): the four operator statements for `status` and `stop`.

const operatorFile = read(sanitizeDir + 'iam_operator.tf')
const blocks = statementBlocks(operatorFile)
const TASKS = 'task/${local.name_prefix}/*'

const grants = (block: string): string[] => bracketValues(block, 'actions')

describe('operator status and stop statements (QVR-256 slice 6)', () => {
  it('describes tasks by task ARN in the sanitize cluster, with no Resource *', () => {
    const block = blocks.get('DescribeRunTasks') ?? ''
    expect(grants(block)).toEqual(['ecs:DescribeTasks'])
    expect(block).toContain(TASKS)
    expect(block).toContain('ecs:cluster')
    expect(block).toContain('aws_ecs_cluster.sanitize.arn')
    expect(block).not.toContain('"*"')
  })

  it('stops only a tagged task of the sanitize cluster (the reaper task carries no tag)', () => {
    const block = blocks.get('StopRunTask') ?? ''
    expect(grants(block)).toEqual(['ecs:StopTask'])
    expect(block).toContain(TASKS)
    expect(block).toContain('ecs:cluster')
    expect(block).toMatch(
      /variable\s*=\s*"aws:ResourceTag\/quiver:sanitize-run"\s*\n\s*values\s*=\s*\["true"\]/,
    )
    expect(block).not.toContain('"*"')
  })

  it('reads task log streams and run audit streams with GetLogEvents and nothing more', () => {
    const block = blocks.get('ReadRunLogs') ?? ''
    expect(grants(block)).toEqual(['logs:GetLogEvents'])
    expect(block).toContain('${aws_cloudwatch_log_group.sanitize.arn}:log-stream:sanitize/*')
    expect(block).toContain('${aws_cloudwatch_log_group.audit.arn}:log-stream:run/*')
    // Not the reaper's streams, not a fetch or start record, and no wildcard stream.
    expect(block).not.toContain('log-stream:reap')
    expect(block).not.toContain('log-stream:fetch')
    expect(block).not.toContain('log-stream:start')
    expect(block).not.toMatch(/log-stream:\*/)
    expect(block).not.toContain('"*"')
  })

  it('writes the stop record to stop streams only', () => {
    const block = blocks.get('AuditStopWrite') ?? ''
    expect(grants(block).sort()).toEqual(['logs:CreateLogStream', 'logs:PutLogEvents'])
    expect(block).toContain('${aws_cloudwatch_log_group.audit.arn}:log-stream:stop/*')
    expect(block).not.toMatch(/log-stream:(?:run|fetch|start)/)
  })

  it('adds no key, secret, metric, exec or second RunTask grant, and keeps the audit mutation Deny', () => {
    for (const sid of ['DescribeRunTasks', 'StopRunTask', 'ReadRunLogs', 'AuditStopWrite']) {
      for (const action of grants(blocks.get(sid) ?? '')) {
        expect(action, sid).not.toMatch(/^(?:kms|secretsmanager|cloudwatch|iam|sts):/)
        expect(action, sid).not.toMatch(/RunTask|ExecuteCommand|Filter|Describe(?:Log|Query)|Start/)
      }
    }
    expect(operatorFile.match(/"ecs:RunTask"/g)).toHaveLength(1)
    expect(operatorFile).not.toContain('ecs:ExecuteCommand')
    expect(operatorFile).toContain('deny_audit_log_mutation.json')
    // The only statement that names the central key is still the S3 pack decrypt.
    const keyed = [...blocks].filter(([, block]) => block.includes('kms:'))
    expect(keyed.map(([sid]) => sid)).toEqual(['CentralKeyViaS3'])
  })

  it('keeps Resource * to the two statements that were already registered', () => {
    const star = [...blocks]
      .filter(([, block]) => block.includes('resources = ["*"]'))
      .map(([sid]) => sid)
    expect(star).toEqual(['DescribeSanitizeTaskDefinition', 'EcsListRunTasks'])
  })
})
