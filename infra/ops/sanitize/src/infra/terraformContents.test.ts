import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { read, sanitizeDir, statementBlocks } from '../testSetup/tfText.js'

const root = new URL('../../../../..', import.meta.url)

function tagKinds(block: string): string[] {
  const kinds: string[] = []
  if (block.includes('aws:RequestTag/')) kinds.push('request')
  if (block.includes('aws:ResourceTag/')) kinds.push('resource')
  return kinds
}

const identityFiles = ['iam.tf', 'iam_operator.tf', 'reaper.tf', 'cluster.tf'].map(
  (name) => sanitizeDir + name,
)

describe('sanitize terraform contents (QVR-19-AC19, QVR-20-AC3, QVR-20-AC4)', () => {
  const cluster = read(sanitizeDir + 'cluster.tf')
  const distribution = read(sanitizeDir + 'distribution.tf')
  const ecr = read(sanitizeDir + 'ecr.tf')

  it('pins task storage, the ECR module, the execution role, and the log CMK', () => {
    expect(cluster).toContain('source writer')
    expect(cluster).not.toContain('db.r6g.large')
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
      'pepper_secret.tf',
    ]
    for (const name of names) {
      expect(read(sanitizeDir + name)).not.toContain('instance_count')
    }
  })

  it('has no sanitize-only key and encrypts the pepper with the central CMK (BH121-4)', () => {
    expect(existsSync(new URL('infra/security-audit/sanitize_kms.tf', root))).toBe(false)
    const everything = [
      ...readdirSync(new URL(sanitizeDir, root))
        .filter((name) => name.endsWith('.tf'))
        .map((name) => read(sanitizeDir + name)),
      read('infra/security-audit/variables.tf'),
    ].join('\n')
    for (const gone of ['pepper_kms_key_arn', 'audit_kms_key_arn', 'sanitize_apply_role_arns']) {
      expect(everything).not.toContain(gone)
    }
    const secret = read(sanitizeDir + 'pepper_secret.tf')
    expect(secret).toMatch(/kms_key_id\s*=\s*local\.central_cmk_arn/)
    expect(secret).not.toContain('count')
  })

  it('reads packs only as the operator or a break-glass role, and only the central key writes', () => {
    const policy = statementBlocks(distribution)
    const read_ = policy.get('DenyGetObjectExceptOperator') ?? ''
    expect(read_).toContain('s3:GetObject')
    expect(read_).toContain('StringNotLike')
    expect(read_).toContain('aws:PrincipalArn')
    expect(read_).toContain('aws_iam_role.operator.arn')
    expect(read_).toContain('var.break_glass_role_arns')
    const put = policy.get('DenyPutWithOtherKey') ?? ''
    expect(put).toContain('s3:x-amz-server-side-encryption-aws-kms-key-id')
    expect(put).toContain('local.central_cmk_arn')
    expect(put).toMatch(/test\s*=\s*"Null"[\s\S]*values\s*=\s*\["false"\]/)
    expect(distribution).toContain('aws:SecureTransport')
  })

  it('denies a put that names any encryption type other than aws:kms, and leaves the default alone (SEC-121-1)', () => {
    const deny = statementBlocks(distribution).get('DenyPutNotKms') ?? ''
    expect(deny).toMatch(/effect\s*=\s*"Deny"/)
    expect(deny).toContain('"s3:PutObject"')
    expect(deny).toMatch(/test\s*=\s*"StringNotEqualsIfExists"/)
    expect(deny).toMatch(/variable\s*=\s*"s3:x-amz-server-side-encryption"/)
    expect(deny).toMatch(/values\s*=\s*\["aws:kms"\]/)
    // IfExists is what lets an upload that names nothing take the bucket default.
    expect(deny).not.toMatch(/test\s*=\s*"StringNotEquals"/)
    expect(distribution).toMatch(/sse_algorithm\s*=\s*"aws:kms"/)
  })

  it('rejects a wildcard in a break-glass role ARN (SEC-121-2)', () => {
    const variables = read(sanitizeDir + 'variables.tf')
    const block = variables.split('variable "break_glass_role_arns"')[1] ?? ''
    expect(block).not.toMatch(/pattern/i)
    expect(block).toContain('expected default')
    const wildcard = /!can\(regex\("([^"]+)", arn\)\)/.exec(block)?.[1]
    expect(wildcard).toBe('[*?]')
    const reject = new RegExp(wildcard as string)
    const account = '1'.repeat(12)
    const exact = `arn:aws:iam::${account}:role/aws-reserved/sso.amazonaws.com/AWSReservedSSO_x_1`
    expect(reject.test(exact)).toBe(false)
    expect(reject.test(`arn:aws:iam::${account}:role/aws-reserved/sso.amazonaws.com/*`)).toBe(true)
    expect(reject.test(`arn:aws:iam::${account}:role/AWSReservedSSO_?_1`)).toBe(true)
  })

  it('takes break-glass roles only as role ARNs', () => {
    const variables = read(sanitizeDir + 'variables.tf')
    const block = variables.split('variable "break_glass_role_arns"')[1] ?? ''
    expect(block).toContain(':role/')
    expect(block).toContain(':root')
    expect(block).toMatch(/default\s*=\s*\[\]/)
  })

  it('lets the task role put packs but never get one (Q5b)', () => {
    const job = read(sanitizeDir + 'iam.tf')
    expect(job).not.toContain('s3:GetObject')
    expect(job).not.toContain('"s3:*"')
    expect(statementBlocks(job).get('PackUpload')).toContain('s3:PutObject')
  })

  it('lets the operator read packs and nothing else in the bucket (fetch)', () => {
    const operator = read(sanitizeDir + 'iam_operator.tf')
    const fetch = statementBlocks(operator).get('FetchPack') ?? ''
    expect(fetch).toContain('s3:GetObject')
    expect(fetch).toContain('/packs/*')
    expect(fetch).not.toContain('s3:Put')
    expect(operator).not.toContain('presign')
    expect(operator).not.toContain('PresignPack')
  })

  it('scopes the pepper decrypt to Secrets Manager and the pepper secret (BH121-7)', () => {
    const decrypt = statementBlocks(read(sanitizeDir + 'iam.tf')).get('PepperKeyViaSecrets') ?? ''
    expect(decrypt).toContain('local.central_cmk_arn')
    expect(decrypt).toContain('secretsmanager.${local.aws_region}.amazonaws.com')
    expect(decrypt).toContain('kms:EncryptionContext:SecretARN')
    expect(decrypt).toContain('aws_secretsmanager_secret.pepper.arn')
  })

  it('limits the operator pack decrypt to S3 and the pack bucket (BH121-7)', () => {
    const decrypt =
      statementBlocks(read(sanitizeDir + 'iam_operator.tf')).get('CentralKeyViaS3') ?? ''
    expect(decrypt).toContain('s3.${local.aws_region}.amazonaws.com')
    expect(decrypt).toContain('kms:EncryptionContext:aws:s3:arn')
    expect(decrypt).toContain('aws_s3_bucket.distribution.arn')
  })
})

describe('sanitize IAM contents (QVR-19-AC38)', () => {
  const iam = read(sanitizeDir + 'iam.tf')
  const blocks = statementBlocks(iam)

  it('splits the three RDS writes onto one tag condition each', () => {
    expect(blocks.get('RdsRestoreSource')).toContain('rds:RestoreDBClusterToPointInTime')
    expect(blocks.get('RdsRestoreSource')).not.toContain('FromSnapshot')
    expect(tagKinds(blocks.get('RdsRestoreSource') ?? '')).toEqual(['request'])
    expect(tagKinds(blocks.get('RdsCreateInstance') ?? '')).toEqual(['request'])
    expect(tagKinds(blocks.get('RdsCloneModifyDelete') ?? '')).toEqual(['resource'])
    expect(tagKinds(blocks.get('RdsTagCloneCreate') ?? '')).toEqual(['request', 'resource'])
    const renew = blocks.get('RdsRenewTtl') ?? ''
    expect(renew).toContain('aws:ResourceTag/quiver:sanitize-clone')
    expect(renew).toContain('quiver:ttl')
    expect(renew).not.toContain('quiver:run-id')
    expect(blocks.get('RdsTagCloneCreate')).toContain('Null')
    const addTags = [...blocks]
      .filter(([, block]) => block.includes('rds:AddTagsToResource'))
      .map(([sid]) => sid)
    expect(addTags.sort()).toEqual(['RdsRenewTtl', 'RdsTagCloneCreate'])
    expect(blocks.get('RdsTagCloneCreate')).toContain('quiver:run-id')
    expect(blocks.get('RdsTagCloneCreate')).toContain('quiver:ttl')
    for (const [sid, block] of blocks) {
      if (!/effect\s*=\s*"Allow"/.test(block)) continue
      expect(block, sid).not.toContain('pg:quiver-prod-')
      expect(block, sid).not.toContain('cluster-pg:quiver-prod-')
    }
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
    // Audit mutation is denied by the shared log-group document (auditLogTerraform.test.ts).
    const everything = readdirSync(new URL(sanitizeDir, root))
      .filter((name) => name.endsWith('.tf'))
      .map((name) => read(sanitizeDir + name))
      .join('\n')
    expect(everything).not.toMatch(/dynamodb/i)
    expect(existsSync(new URL(sanitizeDir + 'audit_table.tf', root))).toBe(false)
  })

  it('keeps every kms statement on the central key with ViaService, and PassRole on two roles', () => {
    for (const file of identityFiles) {
      for (const block of statementBlocks(read(file)).values()) {
        if (!block.includes('kms:')) continue
        expect(block).toContain('local.central_cmk_arn')
        expect(block).toContain('kms:ViaService')
      }
      expect(read(file)).not.toContain('aws_iam_user')
    }
    const operatorPass =
      statementBlocks(read(sanitizeDir + 'iam_operator.tf')).get('PassTaskRoles') ?? ''
    expect(operatorPass).toContain('aws_iam_role.job.arn')
    expect(operatorPass).toContain('aws_iam_role.execution.arn')
    expect(operatorPass).not.toContain('role/*')
    const reaperPass = statementBlocks(read(sanitizeDir + 'reaper.tf')).get('PassTaskRoles') ?? ''
    expect(reaperPass).toContain('aws_iam_role.reaper_task.arn')
    expect(reaperPass).toContain('aws_iam_role.execution.arn')
    expect(reaperPass).not.toContain('aws_iam_role.job.arn')
    expect(reaperPass).not.toContain('role/*')
    const reaperTrust = read(sanitizeDir + 'reaper.tf')
    expect(reaperTrust).toContain('scheduler.amazonaws.com')
    expect(reaperTrust).not.toContain('iam.amazonaws.com')
    const run = statementBlocks(reaperTrust).get('RunReapTask') ?? ''
    expect(run).toContain('ecs:cluster')
    expect(run).toContain('aws_ecs_task_definition.sanitize_reaper')
    expect(run).not.toContain('aws_ecs_task_definition.sanitize.arn')
  })

  it('keeps sanitize state on its own key', () => {
    const backend = read(sanitizeDir + 'backend.hcl')
    expect(backend).toContain('key          = "envs/sanitize/terraform.tfstate"')
    expect(backend).not.toContain('envs/prod/')
    expect(backend).not.toContain('envs/test/')
    expect(backend).not.toContain('envs/dev/')
  })

  it('allows Resource * only for the registered ECR token and ListTasks actions', () => {
    const star = (file: string) =>
      [...statementBlocks(read(file))]
        .filter(([, block]) => block.includes('resources = ["*"]'))
        .map(([sid]) => sid)
    expect(star(sanitizeDir + 'cluster.tf')).toEqual(['EcrAuthToken'])
    expect(star(sanitizeDir + 'iam.tf')).toEqual([
      'EcsListRunTasks',
      'DescribeSanitizeTaskDefinition',
    ])
    expect(star(sanitizeDir + 'iam_operator.tf')).toEqual([
      'DescribeSanitizeTaskDefinition',
      'EcsListRunTasks',
    ])
    expect(star(sanitizeDir + 'reaper.tf')).toEqual([])
    expect(star(sanitizeDir + 'iam_reaper.tf').sort()).toEqual([
      'DescribeSanitizeTasks',
      'ListCloneRecoveryPoints',
      'ListSanitizeTasks',
    ])
    const reaperTask = read(sanitizeDir + 'iam_reaper.tf')
    expect(reaperTask).not.toContain(':log-stream:run/*')
    expect(reaperTask).toContain(':log-stream:reap/*')
    expect(reaperTask).not.toContain('log-stream:fetch/')
    expect(reaperTask).not.toContain('ecs:ListTagsForResource')
    const stop = statementBlocks(reaperTask).get('StopHardMaxTask') ?? ''
    expect(stop).toContain('ecs:StopTask')
    expect(stop).toContain('aws:ResourceTag/quiver:sanitize-run')
    expect(stop).toContain('ecs:cluster')
    const describeTasks = statementBlocks(reaperTask).get('DescribeSanitizeTasks') ?? ''
    expect(describeTasks).toContain('ecs:DescribeTasks')
    expect(describeTasks).toContain('resources = ["*"]')
    expect(describeTasks).toContain('ecs:cluster')
    const copyPaths = [
      'rds:CreateDBClusterSnapshot',
      'rds:CopyDBClusterSnapshot',
      'rds:ModifyDBClusterSnapshotAttribute',
      'rds:StartExportTask',
      'rds:CreateGlobalCluster',
      'rds:StartDBInstanceAutomatedBackupsReplication',
      'rds:CreateDBInstanceReadReplica',
    ]
    const job = read(sanitizeDir + 'iam.tf')
    for (const action of copyPaths) {
      expect(reaperTask, action).not.toContain(action)
      expect(job, action).not.toContain(action)
    }
    for (const action of ['rds:RestoreDBClusterToPointInTime', 's3:GetObject', 's3:PutObject']) {
      expect(reaperTask).not.toContain(action)
    }
    expect(statementBlocks(job).get('DenyEcsTagChange') ?? '').toContain('ecs:UntagResource')
    expect(statementBlocks(reaperTask).get('DenyEcsTagChange') ?? '').toContain('ecs:UntagResource')
    const operator = read(sanitizeDir + 'iam_operator.tf')
    expect(statementBlocks(operator).get('TagStartedTask') ?? '').toContain('ecs:CreateAction')
    const alarms = read(sanitizeDir + 'alarms.tf')
    expect(alarms).toContain('reap pass failed')
    expect(alarms).toContain('clone deletion protection')
    expect(alarms.match(/alarm_actions/g)?.length).toBeGreaterThan(1)
    expect(alarms).toContain('name = "oncall-prod"')
    expect(alarms).not.toMatch(/arn:aws:sns:/)
    expect(read(sanitizeDir + 'parameter_groups.tf')).toContain('"${local.name_prefix}-cluster"')
    expect(read(sanitizeDir + 'main.tf')).toContain('name_prefix = "quiver-sanitize"')
    expect(read(sanitizeDir + 'cluster.tf')).toContain('local.sanitize_image')
    expect(read(sanitizeDir + 'cluster.tf')).toContain('command   = ["reap"]')
    const token = statementBlocks(read(sanitizeDir + 'cluster.tf')).get('EcrAuthToken') ?? ''
    expect(token).toContain('ecr:GetAuthorizationToken')
  })

  it.each(['iam.tf', 'iam_operator.tf'])(
    'gives %s read-only ecs:ListTasks conditioned on the sanitize cluster (Q1)',
    (file) => {
      const list = statementBlocks(read(sanitizeDir + file)).get('EcsListRunTasks') ?? ''
      expect(list).toContain('"ecs:ListTasks"')
      expect(list.match(/actions\s*=\s*\[([^\]]*)\]/)?.[1].trim()).toBe('"ecs:ListTasks"')
      expect(list).toContain('effect    = "Allow"')
      expect(list).toContain('variable = "ecs:cluster"')
      expect(list).toContain('aws_ecs_cluster.sanitize.arn')
    },
  )

  it('has no run lock table and no snapshot restore (B4, B5)', () => {
    expect(existsSync(new URL(sanitizeDir + 'lock_table.tf', root))).toBe(false)
    const everything = readdirSync(new URL(sanitizeDir, root))
      .filter((name) => name.endsWith('.tf'))
      .map((name) => read(sanitizeDir + name))
      .join('\n')
    for (const gone of [
      'LockTable',
      'lock_table',
      'SANITIZE_LOCK_TABLE',
      'RestoreDBClusterFromSnapshot',
      'DescribeDBClusterSnapshots',
      'cluster-snapshot',
      'RdsDescribeSnapshots',
    ]) {
      expect(everything, gone).not.toContain(gone)
    }
  })

  it('leaves the reaper schedule disabled until a CI-built digest is pinned', () => {
    const schedule =
      read(sanitizeDir + 'reaper.tf').split('resource "aws_scheduler_schedule" "reaper"')[1] ?? ''
    expect(schedule).toMatch(/state\s*=\s*var\.reaper_schedule_state/)
    expect(schedule).not.toMatch(/state\s*=\s*"ENABLED"/)
    expect(schedule).toContain('rate(15 minutes)')

    const variable =
      read(sanitizeDir + 'variables.tf').split('variable "reaper_schedule_state"')[1] ?? ''
    expect(variable).toMatch(/default\s*=\s*"DISABLED"/)
    expect(variable).toContain('contains(["ENABLED", "DISABLED"], var.reaper_schedule_state)')
    expect(variable).toContain('reaper_schedule_state must be ENABLED or DISABLED.')

    const heartbeat =
      read(sanitizeDir + 'alarms.tf').split(
        'resource "aws_cloudwatch_metric_alarm" "reap_heartbeat"',
      )[1] ?? ''
    const alarm = heartbeat.split('\nresource "')[0] ?? ''
    expect(alarm).toMatch(
      /actions_enabled\s*=\s*aws_scheduler_schedule\.reaper\.state == "ENABLED"/,
    )
  })

  it('keeps resume out, and the first-run scripts check the simulator cases', () => {
    const cli = read('infra/ops/sanitize/src/cli.ts')
    expect(cli).not.toContain('resume')
    const simulator = read('infra/ops/sanitize/scripts/policy-simulator.sh')
    for (const piece of [
      'ecs:DescribeTasks',
      'ecs:ListTagsForResource',
      'ecs:StopTask',
      'ecs:CreateAction',
      'rds:AddTagsToResource',
      'rds:RemoveTagsFromResource',
      'quiver:run-id',
      'quiver:sanitize-clone',
      'quiver:ttl',
      'policy-simulator:',
    ]) {
      expect(simulator, piece).toContain(piece)
    }
    const trail = read('infra/ops/sanitize/scripts/org-trail-check.sh')
    expect(trail).toContain('IsOrganizationTrail')
    expect(trail).toContain('IncludeManagementEvents')
    expect(trail).toContain('rds.amazonaws.com')
    expect(trail).toContain('org-trail:')
    for (const file of ['infra/envs/prod/iam_github.tf', 'infra/envs/test/iam_github.tf']) {
      const text = read(file)
      const deny = statementBlocks(text).get('DenyCloneTagChange') ?? ''
      expect(deny, file).toContain('rds:AddTagsToResource')
      expect(deny, file).toContain('rds:RemoveTagsFromResource')
      expect(deny, file).toContain('quiver-sanitize-')
    }
  })
})

describe('deployed release parameter', () => {
  it('creates the placeholder and ignores later applies', () => {
    const parameter = read('infra/envs/prod/deployed_release.tf')
    expect(parameter).toContain('name  = "quiver-prod-deployed-release"')
    expect(parameter).toContain('type  = "String"')
    expect(parameter).toContain('value = "unset"')
    expect(parameter).toContain('ignore_changes = [value]')
    expect(parameter).not.toContain('kms')
  })

  it('allows only PutParameter on the prod deploy role', () => {
    const policy = read('infra/envs/prod/iam_github.tf')
    const allow = statementBlocks(policy).get('PutDeployedRelease') ?? ''
    expect(allow).toContain('ssm:PutParameter')
    expect(allow).not.toContain('ssm:GetParameter')
    expect(allow).not.toContain('ssm:DeleteParameter')
    expect(allow).toContain('aws_ssm_parameter.deployed_release.arn')
  })

  it('denies parameter writes on the sanitize roles and the test deploy role', () => {
    for (const file of [
      'infra/envs/sanitize/deployed_release.tf',
      'infra/envs/test/iam_github.tf',
    ]) {
      const deny = statementBlocks(read(file)).get('DenyDeployedReleaseWrite') ?? ''
      for (const action of [
        'ssm:PutParameter',
        'ssm:DeleteParameter',
        'ssm:DeleteParameters',
        'ssm:LabelParameterVersion',
        'ssm:AddTagsToResource',
        'ssm:RemoveTagsFromResource',
      ]) {
        expect(deny, `${file} ${action}`).toContain(action)
      }
      expect(deny).toMatch(/parameter\/quiver-prod-deployed-release|deployed_release_parameter_arn/)
      expect(deny).not.toContain('ssm:GetParameter')
    }
    const reader =
      statementBlocks(read('infra/envs/sanitize/deployed_release.tf')).get('ReadDeployedRelease') ??
      ''
    expect(reader).toContain('ssm:GetParameter')
    expect(reader).not.toContain('ssm:GetParameters')
  })

  it('fails if a future pin role appears without the deny document', () => {
    const walk = (dir: string): string[] =>
      readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((entry) => {
        const path = `${dir}${entry.name}`
        if (entry.isDirectory()) return walk(`${path}/`)
        return entry.name.endsWith('.tf') ? [path] : []
      })
    for (const file of walk('infra/')) {
      const text = read(file)
      if (!/pin-job|sanitize-release/.test(text)) continue
      expect(text, file).toContain('deny_deployed_release')
    }
  })

  it('changes the test env only by the deployed-release deny', () => {
    const repo = fileURLToPath(root)
    let base = 'HEAD'
    try {
      base = execFileSync('git', ['merge-base', 'HEAD', 'origin/master'], {
        cwd: repo,
        encoding: 'utf8',
      }).trim()
    } catch {
      base = execFileSync('git', ['merge-base', 'HEAD', 'master'], {
        cwd: repo,
        encoding: 'utf8',
      }).trim()
    }
    const diff = execFileSync('git', ['diff', base, '--', 'infra/envs/test'], {
      cwd: repo,
      encoding: 'utf8',
    })
    const files = [...diff.matchAll(/^diff --git a\/(\S+) /gm)].map((match) => match[1])
    expect(files).toEqual(['infra/envs/test/iam_github.tf'])
    const baseText = execFileSync('git', ['show', `${base}:infra/envs/test/iam_github.tf`], {
      cwd: repo,
      encoding: 'utf8',
    })
    const current = read('infra/envs/test/iam_github.tf')
    expect(current.startsWith(baseText)).toBe(true)
    const added = current.slice(baseText.length)
    expect(added).toContain('DenyDeployedReleaseWrite')
    expect(added).toContain('ssm:PutParameter')
    expect(added).not.toMatch(/task_definition|image_digest|schedule_state/)
    const addedSids = [...added.matchAll(/sid\s*=\s*"([^"]+)"/g)].map((match) => match[1])
    expect(addedSids).toEqual(['DenyDeployedReleaseWrite'])
  })
})
