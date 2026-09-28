import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../../')

type Statement = {
  Sid?: string
  Action: string | string[]
  Resource: string | string[]
  Condition?: {
    StringLike?: { 's3:prefix'?: string[] }
    StringEquals?: { 'kms:ViaService'?: string }
  }
}

function actionsOf(s: Statement): string[] {
  return Array.isArray(s.Action) ? s.Action : [s.Action]
}

describe('file-relay task policies', () => {
  it('API task policy lists inbound only and has no split/archive Get', () => {
    const raw = readFileSync(path.join(repoRoot, 'docs/iam/api-task-role.policy.json'), 'utf8')
    const statements = JSON.parse(raw) as Statement[]
    const inbox = statements.find((s) => s.Sid === 'ListSunoInboundInboxOnly')
    expect(inbox).toBeDefined()
    expect(actionsOf(inbox!)).toEqual(['s3:ListBucket', 's3:GetBucketLocation'])
    expect(inbox!.Resource).toContain('file-relay')
    expect(inbox!.Condition?.StringLike?.['s3:prefix']).toEqual([
      'partners/suno/inbound/',
      'partners/suno/inbound/*',
    ])
    expect(statements.find((s) => s.Sid === 'GetSunoSplitPrefix')).toBeUndefined()
    expect(statements.find((s) => s.Sid === 'GetSunoArchivePrefix')).toBeUndefined()
    for (const s of statements) {
      const resources = Array.isArray(s.Resource) ? s.Resource : [s.Resource]
      const touchesInbound = resources.some(
        (r) =>
          r.includes('partners/suno/inbound') || r.endsWith('file-relay-<hipaa-prod-account-id>'),
      )
      if (!touchesInbound) continue
      expect(actionsOf(s).some((a) => a === 's3:GetObject' || a === 's3:GetObjectVersion')).toBe(
        false,
      )
    }
  })

  it('harvest task policy Gets split and archive, with no inbound List or Get', () => {
    const raw = readFileSync(path.join(repoRoot, 'docs/iam/harvest-task-role.policy.json'), 'utf8')
    const statements = JSON.parse(raw) as Statement[]
    const splitGet = statements.find((s) => s.Sid === 'GetSunoSplitPrefix')
    expect(splitGet).toBeDefined()
    expect(actionsOf(splitGet!)).toEqual(['s3:GetObject'])
    expect(splitGet!.Resource).toMatch(/file-relay.*\/cdr\/suno\/split\/\*$/)
    const archiveGet = statements.find((s) => s.Sid === 'GetSunoArchivePrefix')
    expect(archiveGet).toBeDefined()
    expect(actionsOf(archiveGet!)).toEqual(['s3:GetObject', 's3:GetObjectVersion'])
    expect(archiveGet!.Resource).toMatch(/file-relay.*\/cdr\/suno\/archive\/\*$/)
    const via = statements.find((s) => s.Sid === 'S3ViaServiceKms')
    expect(via).toBeDefined()
    expect(actionsOf(via!)).toEqual(['kms:Decrypt'])
    expect(via!.Resource).toBe('<central-cmk-arn>')
    expect(via!.Condition?.StringEquals?.['kms:ViaService']).toBe('s3.us-east-2.amazonaws.com')
    const appFields = statements.find((s) => s.Sid === 'AppFieldsKms')
    expect(appFields).toBeDefined()
    expect(actionsOf(appFields!)).toEqual(['kms:Encrypt', 'kms:Decrypt', 'kms:DescribeKey'])
    expect(appFields!.Resource).toBe('<app-fields-kms-key-arn>')
    expect(JSON.stringify(statements)).not.toMatch(/partners\/suno\/inbound/)
    expect(JSON.stringify(statements)).not.toMatch(/cognito-idp/)
    expect(JSON.stringify(statements)).not.toMatch(/documents/)
    expect(actionsOf(via!)).not.toContain('kms:GenerateDataKey')
    for (const s of statements) {
      expect(actionsOf(s)).not.toContain('s3:ListBucket')
    }
  })

  it('prod and test harvest terraform use the dedicated harvest role', () => {
    for (const rel of ['infra/envs/prod/cdr_harvest.tf', 'infra/envs/test/cdr_harvest.tf']) {
      const raw = readFileSync(path.join(repoRoot, rel), 'utf8')
      expect(raw).toMatch(/task_role_arn\s+=\s+aws_iam_role\.cdr_harvest_task\.arn/)
      expect(raw).not.toMatch(/task_role_arn\s+=\s+module\.ecs_service\.task_role_arn/)
      expect(raw).not.toMatch(/module\.sftp_relay\.bucket_arn/)
      expect(raw).toMatch(
        /file\("\$\{path\.module\}\/\.\.\/\.\.\/\.\.\/docs\/iam\/harvest-task-role\.policy\.json"\)/,
      )
    }
  })

  it('splitter terraform has no Sage outbound Put', () => {
    const raw = readFileSync(path.join(repoRoot, 'infra/envs/prod/suno_split.tf'), 'utf8')
    expect(raw).not.toMatch(/partners\/sage\/outbound/)
    expect(raw).toMatch(/partners\/suno\/inbound/)
  })

  it('publisher terraform Gets split and Puts input only, with no List, Get, or Delete on Sage outbound', () => {
    const raw = readFileSync(path.join(repoRoot, 'infra/envs/prod/sage_publish.tf'), 'utf8')
    expect(raw).toMatch(/cdr\/suno\/split\/\*/)
    expect(raw).not.toMatch(/partners\/sage\/outbound\/\*/)
    expect(raw).not.toMatch(/partners\/suno\/inbound/)
    expect(raw).not.toMatch(/cdr\/suno\/archive/)
    expect(raw).toMatch(/kms:ViaService/)
    expect(raw).not.toMatch(/APP_FIELDS/)
    const policyStart = raw.indexOf('data "aws_iam_policy_document" "sage_publish_task"')
    const policyEnd = raw.indexOf('resource "aws_iam_role_policy" "sage_publish_task"')
    expect(policyStart).toBeGreaterThanOrEqual(0)
    expect(policyEnd).toBeGreaterThan(policyStart)
    const statements = raw
      .slice(policyStart, policyEnd)
      .split(/statement \{/)
      .slice(1)
    const sage = statements.filter((s) => s.includes('partners/sage/'))
    expect(sage).toHaveLength(1)
    expect(sage[0]).toContain('s3:PutObject')
    expect(sage[0]).toContain('partners/sage/outbound/input/*')
    expect(sage[0]).not.toMatch(/s3:List|s3:GetObject|s3:DeleteObject/)
  })

  it('sage loaddata permissions are the explicit seven and not a wildcard', () => {
    const raw = readFileSync(
      path.join(repoRoot, 'infra/containers/sftp-relay/loaddata.example.json'),
      'utf8',
    )
    const doc = JSON.parse(raw) as {
      users: Array<{
        username: string
        permissions: Record<string, string[]>
        filesystem: { s3config: { key_prefix: string } }
      }>
    }
    const sage = doc.users.find((u) => u.username === 'sage')
    expect(sage?.filesystem.s3config.key_prefix).toBe('partners/sage/outbound/')
    expect(sage?.permissions['/']).toEqual([
      'list',
      'download',
      'upload',
      'overwrite',
      'rename',
      'delete',
      'create_dirs',
    ])
    expect(sage?.permissions['/']).not.toContain('*')
  })

  it('SFTPGo task role is prefix-scoped to partner homes and cannot Get split or archive', () => {
    const raw = readFileSync(path.join(repoRoot, 'infra/modules/sftp_relay/iam.tf'), 'utf8')
    const start = raw.search(/data "aws_iam_policy_document" "task_inline"/)
    const end = raw.search(/resource "aws_iam_role_policy" "task_inline"/)
    expect(start).toBeGreaterThanOrEqual(0)
    expect(end).toBeGreaterThan(start)
    const task = raw.slice(start, end)
    expect(task).toContain('sid    = "ListPartnerHomes"')
    expect(task).toContain('sid    = "ObjectAccessPartnerHomes"')
    expect(task).toContain('partners/suno/inbound/')
    expect(task).toContain('partners/suno/inbound/*')
    expect(task).toContain('partners/sage/outbound/')
    expect(task).toContain('partners/sage/outbound/*')
    expect(task).toContain('kms:ViaService')
    expect(task).toMatch(/s3\.\$\{var\.aws_region\}\.amazonaws\.com/)
    expect(task).not.toMatch(/\$\{arn\}\/\*/)
    expect(task).not.toContain('cdr/suno/split')
    expect(task).not.toContain('cdr/suno/archive')
    expect(task).not.toContain('sid    = "ObjectAccessRelayBuckets"')
    expect(task).not.toContain('sid    = "ListRelayBuckets"')
    const moduleReadme = readFileSync(
      path.join(repoRoot, 'infra/modules/sftp_relay/README.md'),
      'utf8',
    )
    expect(moduleReadme).not.toMatch(/task role can access the whole relay bucket/)
    expect(moduleReadme).toContain('partners/suno/inbound/')
    expect(moduleReadme).toContain('partners/sage/outbound/')
    expect(readFileSync(path.join(repoRoot, 'docs/sftp-relay-operations.md'), 'utf8')).toContain(
      'Loaddata alone is not enough after the role is prefix-scoped',
    )
  })
})
