import { describe, expect, it } from 'vitest'
import { read, sanitizeDir, statementBlocks } from '../testSetup/tfText.js'

const logs = read(sanitizeDir + 'audit_logs.tf')
const DENIED = [
  'logs:DeleteLogGroup',
  'logs:DeleteLogStream',
  'logs:PutRetentionPolicy',
  'logs:DeleteRetentionPolicy',
  'logs:AssociateKmsKey',
  'logs:DisassociateKmsKey',
  'logs:PutDataProtectionPolicy',
  'logs:DeleteDataProtectionPolicy',
  'logs:PutResourcePolicy',
  'logs:DeleteResourcePolicy',
]

/** Policy document block (by Terraform name) inside a file. */
function document(file: string, name: string): string {
  const text = read(sanitizeDir + file)
  const marker = `data "aws_iam_policy_document" "${name}" {`
  const start = text.indexOf(marker)
  expect(start, `${name} in ${file}`).toBeGreaterThan(-1)
  const next = text.indexOf('\nresource ', start)
  return text.slice(start, next === -1 ? undefined : next)
}

describe('audit log group (QVR-121 B2a, BH121-1/2, BH121P-1/2)', () => {
  it('keeps 365 days, cannot be destroyed, and uses default encryption (BH121P-2)', () => {
    const group = logs.split('data "aws_iam_policy_document"')[0] ?? ''
    expect(group).toMatch(/retention_in_days\s*=\s*365/)
    expect(group).toMatch(/prevent_destroy\s*=\s*true/)
    expect(group).not.toContain('kms_key_id')
    expect(logs).not.toContain('central_cmk_arn')
  })

  it.each(DENIED)('denies %s on the audit group', (action) => {
    const deny = statementBlocks(logs).get('DenyAuditLogMutation') ?? ''
    expect(deny).toContain('effect = "Deny"')
    expect(deny).toContain(`"${action}"`)
    expect(deny).toContain('aws_cloudwatch_log_group.audit.arn')
  })

  it.each([
    ['iam.tf', 'job'],
    ['iam_operator.tf', 'operator'],
    ['reaper.tf', 'reaper'],
    ['cluster.tf', 'execution'],
    ['iam_reaper.tf', 'reaper_task'],
  ])('includes the audit Deny in the %s role document', (file, name) => {
    expect(document(file, name)).toContain(
      'data.aws_iam_policy_document.deny_audit_log_mutation.json',
    )
    expect(document(file, name)).toContain(
      'data.aws_iam_policy_document.deny_deployed_release.json',
    )
  })

  it('lets the task role write only run streams', () => {
    const job = document('iam.tf', 'job')
    const write = statementBlocks(job).get('AuditRunWrite') ?? ''
    expect(write).toContain('logs:PutLogEvents')
    expect(write).toContain(':log-stream:run/*')
    expect(job).not.toContain('log-stream:fetch/')
    expect(job).not.toContain('log-stream:*')
  })

  it('lets the operator write fetch and start streams', () => {
    const operator = document('iam_operator.tf', 'operator')
    const write = statementBlocks(operator).get('AuditFetchWrite') ?? ''
    expect(write).toContain('logs:PutLogEvents')
    expect(write).toContain(':log-stream:fetch/*')
    expect(write).toContain(':log-stream:start/*')
    // The operator may read run streams (status), but never write one.
    expect(write).not.toContain('log-stream:run/')
    expect(write).not.toContain('log-stream:stop/')
    const stopWrite = statementBlocks(operator).get('AuditStopWrite') ?? ''
    expect(stopWrite).toContain(':log-stream:stop/*')
    expect(stopWrite).not.toContain('log-stream:run/')
    expect(stopWrite).not.toContain('log-stream:fetch/')
    for (const [sid, block] of statementBlocks(operator)) {
      if (!block.includes('logs:PutLogEvents')) continue
      expect(block, sid).not.toContain('log-stream:run/')
    }
  })

  it('lets the reaper task role write only reap streams', () => {
    const reaper = document('iam_reaper.tf', 'reaper_task')
    const write = statementBlocks(reaper).get('AuditReapWrite') ?? ''
    expect(write).toContain(':log-stream:reap/*')
    expect(write).not.toContain(':log-stream:run/*')
  })

  it('gives the execution and scheduler roles no write access to the audit group', () => {
    for (const [file, name] of [
      ['cluster.tf', 'execution'],
      ['reaper.tf', 'reaper'],
    ]) {
      for (const [sid, block] of statementBlocks(document(file, name))) {
        if (!block.includes('aws_cloudwatch_log_group.audit')) continue
        expect(sid).toBe('DenyAuditLogMutation')
      }
      expect(document(file, name)).not.toContain('log-stream:run/')
      expect(document(file, name)).not.toContain('log-stream:fetch/')
    }
  })

  it.each(['s3:PutObject*', 's3:PutObjectTagging', 's3:DeleteObject*', 's3:PutBucket*'])(
    'denies the operator %s on the pack bucket',
    (action) => {
      const deny =
        statementBlocks(document('iam_operator.tf', 'operator')).get('DenyPackWrites') ?? ''
      expect(deny).toContain('effect = "Deny"')
      expect(deny).toContain(`"${action}"`)
      expect(deny).toContain('aws_s3_bucket.distribution.arn')
    },
  )

  it('hands the task the group name and lets it tag the packs it uploads', () => {
    expect(read(sanitizeDir + 'cluster.tf')).toMatch(
      /SANITIZE_AUDIT_LOG_GROUP[^\n]*aws_cloudwatch_log_group\.audit\.name/,
    )
    const upload = statementBlocks(document('iam.tf', 'job')).get('PackUpload') ?? ''
    expect(upload).toContain('s3:PutObjectTagging')
    expect(upload).toContain('/packs/*')
  })

  it('exports the group name for the task and the runbook', () => {
    expect(read(sanitizeDir + 'outputs.tf')).toContain('aws_cloudwatch_log_group.audit.name')
  })
})
