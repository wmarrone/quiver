import { readFileSync, existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../../..', import.meta.url)

function read(rel: string): string {
  return readFileSync(new URL(rel, root), 'utf8')
}

function statementBlocks(text: string): Map<string, string> {
  const blocks = new Map<string, string>()
  for (const part of text.split(/\n {2}statement \{/)) {
    const sid = part.match(/sid\s*=\s*"([^"]+)"/)
    if (sid) blocks.set(sid[1], part)
  }
  return blocks
}

function tagKinds(block: string): string[] {
  const kinds: string[] = []
  if (block.includes('aws:RequestTag/')) kinds.push('request')
  if (block.includes('aws:ResourceTag/')) kinds.push('resource')
  return kinds
}

const sanitizeDir = 'infra/envs/sanitize/'
const identityFiles = ['iam.tf', 'iam_operator.tf', 'reaper.tf', 'cluster.tf'].map(
  (name) => sanitizeDir + name,
)

describe('sanitize terraform contents (QVR-19-AC19, QVR-20-AC3, QVR-20-AC4)', () => {
  const cluster = read(sanitizeDir + 'cluster.tf')
  const distribution = read(sanitizeDir + 'distribution.tf')
  const ecr = read(sanitizeDir + 'ecr.tf')
  const kms = read('infra/security-audit/sanitize_kms.tf')

  it('pins task storage, the ECR module, the execution role, and the log CMK', () => {
    expect(cluster).toContain('db.r6g.large')
    expect(cluster).toMatch(/size_in_gib\s*=\s*50/)
    expect(cluster).toMatch(/execution_role_arn\s*=/)
    expect(cluster).toMatch(/kms_key_id\s*=\s*local\.central_cmk_arn/)
    expect(ecr).toContain('source = "../../modules/ecr"')
    expect(ecr).toMatch(/kms_key_arn\s*=\s*local\.central_cmk_arn/)
    expect(existsSync(new URL(sanitizeDir + 'iam_fetch.tf', root))).toBe(false)
  })

  it('expires packs in 14 days and blocks public and non-TLS access', () => {
    expect(distribution).toMatch(/days\s*=\s*14/)
    expect(distribution).toContain('aws:SecureTransport')
    expect(distribution).toContain('["false"]')
    expect(distribution).toMatch(/block_public_acls\s*=\s*true/)
    expect(distribution).toMatch(/block_public_policy\s*=\s*true/)
    expect(distribution).toMatch(/ignore_public_acls\s*=\s*true/)
    expect(distribution).toMatch(/restrict_public_buckets\s*=\s*true/)
  })

  it('keeps instance_count out of the sanitize composition', () => {
    const names = [
      'main.tf',
      'iam.tf',
      'iam_operator.tf',
      'cluster.tf',
      'network.tf',
      'reaper.tf',
      'distribution.tf',
      'audit_table.tf',
      'lock_table.tf',
      'pepper_secret.tf',
    ]
    for (const name of names) {
      expect(read(sanitizeDir + name)).not.toContain('instance_count')
    }
  })

  it('registers the pepper and audit keys without the workload account root', () => {
    expect(kms).toContain('aws_kms_key" "sanitize_pepper"')
    expect(kms).toContain('aws_kms_key" "sanitize_audit"')
    expect(kms.match(/prevent_destroy = true/g)?.length).toBe(2)
    expect(kms).not.toContain('419022575367:root')
    expect(kms).not.toContain('hipaa_prod_account_id}:root')
    const pepper = kms.split('data "aws_iam_policy_document" "sanitize_audit"')[0] ?? ''
    const audit = kms.split('data "aws_iam_policy_document" "sanitize_audit"')[1] ?? ''
    expect(pepper).toContain('EnableIAMUserPermissions')
    expect(pepper).not.toContain('OperatorRole')
    expect(audit).toContain('EnableIAMUserPermissions')
    expect(audit).toContain('sanitize_operator_role_arn')
    expect(audit).toContain('OperatorRoleData')
  })
})

describe('sanitize IAM contents (QVR-19-AC38)', () => {
  const iam = read(sanitizeDir + 'iam.tf')
  const blocks = statementBlocks(iam)

  it('splits the three RDS writes onto one tag condition each', () => {
    expect(blocks.get('RdsRestoreSource')).toContain('rds:RestoreDBClusterFromSnapshot')
    expect(tagKinds(blocks.get('RdsRestoreSource') ?? '')).toEqual(['request'])
    expect(tagKinds(blocks.get('RdsCreateInstance') ?? '')).toEqual(['request'])
    expect(tagKinds(blocks.get('RdsCloneModifyDelete') ?? '')).toEqual(['resource'])
    expect(tagKinds(blocks.get('RdsDescribeSnapshots') ?? '')).toEqual([])
    expect(tagKinds(blocks.get('RdsTagClone') ?? '')).toEqual(['request'])
    expect(blocks.get('RdsDescribe')).toContain('cluster:*')
    for (const [sid, block] of blocks) {
      if (!block.includes('rds:AddTagsToResource')) continue
      expect(block, sid).not.toContain('quiver-prod-')
    }
    expect(blocks.get('DenyIamDbAuth')).toContain('arn:aws:rds-db:')
    expect(blocks.get('DenyIamDbAuth')).toContain('dbuser:')
    const prodDeny = blocks.get('DenyProdTestRds') ?? ''
    expect(prodDeny.slice(0, prodDeny.indexOf('resources'))).not.toContain('rds-db:connect')
  })

  it('denies prod and test RDS changes and audit mutation on every sanitize role', () => {
    expect(iam).toContain('secret:quiver-prod-*')
    expect(iam).toContain('secret:quiver-test-*')
    expect(iam).toContain(':cluster:quiver-prod-*')
    expect(iam).toContain(':cluster:quiver-test-*')
    expect(iam).toContain(':db:quiver-prod-*')
    expect(iam).toContain(':db:quiver-test-*')
    const roleFiles = [
      sanitizeDir + 'iam.tf',
      sanitizeDir + 'iam_operator.tf',
      sanitizeDir + 'reaper.tf',
      sanitizeDir + 'cluster.tf',
      sanitizeDir + 'audit_table.tf',
    ]
    for (const file of roleFiles) {
      const text = read(file)
      expect(text).toContain('dynamodb:UpdateItem')
      expect(text).toContain('dynamodb:DeleteItem')
      expect(text).toContain('dynamodb:BatchWriteItem')
    }
  })

  it('keeps kms data-use on ViaService or a sanitize key, and PassRole on two roles', () => {
    for (const file of identityFiles) {
      for (const block of statementBlocks(read(file)).values()) {
        if (!block.includes('kms:')) continue
        const namesSanitizeKey =
          block.includes('pepper_kms_key_arn') || block.includes('audit_kms_key_arn')
        const viaService = block.includes('kms:ViaService')
        const central = block.includes('local.central_cmk_arn')
        if (central) expect(viaService).toBe(true)
        expect(viaService || namesSanitizeKey).toBe(true)
      }
      expect(read(file)).not.toContain('aws_iam_user')
    }
    for (const file of ['iam_operator.tf', 'reaper.tf']) {
      const pass = statementBlocks(read(sanitizeDir + file)).get('PassTaskRoles') ?? ''
      expect(pass).toContain('aws_iam_role.job.arn')
      expect(pass).toContain('aws_iam_role.execution.arn')
      expect(pass).not.toContain('role/*')
    }
    const reaperTrust = read(sanitizeDir + 'reaper.tf')
    expect(reaperTrust).toContain('scheduler.amazonaws.com')
    expect(reaperTrust).not.toContain('iam.amazonaws.com')
    const run = statementBlocks(reaperTrust).get('RunReapTask') ?? ''
    expect(run).toContain('ecs:cluster')
    expect(run).toContain('aws_ecs_task_definition.sanitize')
  })

  it('keeps pepper and audit data-key actions on kms:ViaService', () => {
    const pepperKey = read('infra/security-audit/sanitize_kms.tf')
    const dataAction = /kms:(?:Decrypt|Encrypt|GenerateDataKey|ReEncrypt)/
    for (const block of pepperKey.split(/statement \{/).slice(1)) {
      if (!dataAction.test(block)) continue
      expect(block).toContain('kms:ViaService')
    }
    expect(pepperKey).toContain('ApplyRolePepperData')
    expect(pepperKey).toContain('secretsmanager.${var.aws_region}.amazonaws.com')
  })

  it('keeps sanitize state on its own key', () => {
    const backend = read(sanitizeDir + 'backend.hcl')
    expect(backend).toContain('key          = "envs/sanitize/terraform.tfstate"')
    expect(backend).not.toContain('envs/prod/')
    expect(backend).not.toContain('envs/test/')
    expect(backend).not.toContain('envs/dev/')
  })

  it('allows Resource * only for the registered ECR auth token action', () => {
    const starFiles = identityFiles.filter((file) => read(file).includes('resources = ["*"]'))
    expect(starFiles).toEqual([sanitizeDir + 'cluster.tf'])
    const token = statementBlocks(read(sanitizeDir + 'cluster.tf')).get('EcrAuthToken') ?? ''
    expect(token).toContain('ecr:GetAuthorizationToken')
    expect(token).toContain('resources = ["*"]')
  })
})
