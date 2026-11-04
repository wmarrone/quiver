import { existsSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EXPECTED_TEST_ENV, prodGrant, testEnvLock } from '../testSetup/tfLockCatalog.js'
import { SENTINEL_DIGEST, SANITIZE_REPOSITORY } from '../pin/targets.js'
import {
  bracketValues,
  documentBlock,
  read,
  sanitizeDir,
  statementBlocks,
  tfFiles,
} from '../testSetup/tfText.js'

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
    const block =
      variables.split('variable "break_glass_role_arns"')[1]?.split('\nvariable ')[0] ?? ''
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
    const block =
      variables.split('variable "break_glass_role_arns"')[1]?.split('\nvariable ')[0] ?? ''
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
    expect(star(sanitizeDir + 'iam_ci_release.tf')).toEqual([
      'DescribeSanitizeTaskDefinition',
      'DeregisterSanitizeTaskDefinition',
      'DescribeAlarms',
      'DescribeSanitizeNetwork',
      'ListOpenIDConnectProviders',
      'DescribeLogGroups',
      'ListTopics',
    ])
    const registered = registeredStarActions()
    expect(registered.has('ecs:RegisterTaskDefinition')).toBe(false)
    for (const file of [
      sanitizeDir + 'cluster.tf',
      sanitizeDir + 'iam.tf',
      sanitizeDir + 'iam_operator.tf',
      sanitizeDir + 'iam_reaper.tf',
      sanitizeDir + 'iam_ci_release.tf',
      sanitizeDir + 'iam_ci_build.tf',
      'infra/envs/prod/iam_github.tf',
    ]) {
      for (const [, block] of statementBlocks(read(file))) {
        if (!block.includes('resources = ["*"]')) continue
        for (const action of bracketValues(block, 'actions')) {
          expect(registered.has(action), `${file} ${action}`).toBe(true)
        }
      }
    }
    expect(star(sanitizeDir + 'iam_ci_build.tf')).toEqual([])
    expect(star('infra/envs/prod/iam_github.tf')).toEqual(['DescribeTaskDefinition'])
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

  it('enables the reaper only for a real digest', () => {
    const image = read(sanitizeDir + 'image.tf')
    const sentinel = `sha256:${'0'.repeat(64)}`
    expect(SENTINEL_DIGEST).toBe(sentinel)
    expect(image).toContain('format("sha256:%s", join("", [for _ in range(64) : "0"]))')
    expect(image).not.toMatch(/0{64}/)
    expect(image).toContain('module.sanitize_digest_guard.schedule_state')
    expect(image).not.toContain('sanitize_digest_is_real')
    expect(image).toContain('aws_ecs_container_definition')
    expect(image).toContain('other_live_digest')
    expect(image).not.toContain('var.live_sanitize_image_digest')
    expect(SANITIZE_REPOSITORY).toBe('quiver-sanitize')

    expect(read(sanitizeDir + 'variables.tf')).not.toContain('reaper_schedule_state')
    expect(read(sanitizeDir + 'variables.tf')).not.toContain('sanitize_image_tag')
    expect(existsSync(new URL(sanitizeDir + 'terraform.tfvars.example', root))).toBe(false)

    const schedule =
      read(sanitizeDir + 'reaper.tf').split('resource "aws_scheduler_schedule" "reaper"')[1] ?? ''
    expect(schedule).toMatch(/state\s*=\s*local\.reaper_schedule_state/)
    expect(schedule).not.toMatch(/state\s*=\s*"ENABLED"/)
    expect(schedule).toContain('rate(15 minutes)')
    expect(read(sanitizeDir + 'reaper.tf')).not.toContain('var.reaper_schedule_state')

    const heartbeat =
      read(sanitizeDir + 'alarms.tf').split(
        'resource "aws_cloudwatch_metric_alarm" "reap_heartbeat"',
      )[1] ?? ''
    const alarm = heartbeat.split('\nresource "')[0] ?? ''
    expect(alarm).toMatch(
      /actions_enabled\s*=\s*aws_scheduler_schedule\.reaper\.state == "ENABLED"/,
    )
    expect(read(sanitizeDir + 'cluster.tf')).not.toContain(':bootstrap')
    expect(read(sanitizeDir + 'image.tf')).toContain('@${local.sanitize_pinned_digest}')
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

  it('allows GetParameter and PutParameter, DescribeServices, and DescribeTaskDefinition', () => {
    const grant = prodGrant()
    const doc = documentBlock(read('infra/envs/prod/iam_github.tf'), 'put_deployed_release')
    const blocks = statementBlocks(doc)
    expect(bracketValues(blocks.get('PutDeployedRelease') ?? '', 'actions').sort()).toEqual([
      'ssm:GetParameter',
      'ssm:PutParameter',
    ])
    expect(grant.resources).toEqual(['aws_ssm_parameter.deployed_release.arn'])
    expect(bracketValues(blocks.get('DescribeProdApiService') ?? '', 'actions')).toEqual([
      'ecs:DescribeServices',
    ])
    expect(bracketValues(blocks.get('DescribeProdApiService') ?? '', 'resources')).toEqual([
      'module.ecs_service.service_arn',
    ])
    expect(bracketValues(blocks.get('DescribeTaskDefinition') ?? '', 'actions')).toEqual([
      'ecs:DescribeTaskDefinition',
    ])
    expect(bracketValues(blocks.get('DescribeTaskDefinition') ?? '', 'resources')).toEqual(['*'])
    expect(grant.sids).toEqual([
      'PutDeployedRelease',
      'DescribeProdApiService',
      'DescribeTaskDefinition',
    ])
    expect(grant.rolePolicies).toEqual([
      'clinical_measures_backfill_run',
      'deny_sanitize_clone_tags',
      'put_deployed_release',
    ])
    expect(read('infra/envs/prod/iam_github.tf')).not.toMatch(/pin-job|sanitize-release/)
  })

  it('denies parameter writes on the sanitize roles and the test deploy role', () => {
    for (const file of [
      'infra/envs/sanitize/deployed_release.tf',
      'infra/envs/test/iam_github.tf',
    ]) {
      const deny = statementBlocks(read(file)).get('DenyDeployedReleaseWrite') ?? ''
      expect(deny, file).toMatch(/effect\s*=\s*"Deny"/)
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

  it('locks the test env files, resources, and the deployed-release deny', () => {
    const lock = testEnvLock()
    expect(lock.files).toEqual(EXPECTED_TEST_ENV.files)
    expect(lock.resources).toEqual(EXPECTED_TEST_ENV.resources)
    expect(lock.sids).toEqual(EXPECTED_TEST_ENV.sids)
    expect(lock.denyActions).toEqual(EXPECTED_TEST_ENV.denyActions)
    expect(lock.denyResources).toEqual(EXPECTED_TEST_ENV.denyResources)
    expect(lock.imageDigestCounts).toEqual(EXPECTED_TEST_ENV.imageDigestCounts)
    expect(lock.scheduleState).toEqual([])
    expect(lock.sanitizeFamily).toEqual([])
  })
})

function registeredStarActions(): Set<string> {
  const actions = new Set<string>()
  for (const line of read('docs/dev/engineering-standards.md').split('\n')) {
    const cell = line.split('|')[1] ?? ''
    if (!cell.includes('Resource: "*"')) continue
    const prefixed = [...cell.matchAll(/`([a-z0-9-]+:[A-Za-z0-9]+)`/g)].map(
      (match) => match[1] ?? '',
    )
    const service = prefixed[0]?.split(':')[0]
    for (const action of prefixed) actions.add(action)
    if (!service) continue
    for (const bare of cell.matchAll(/`([A-Z][A-Za-z0-9]+)`/g)) {
      actions.add(`${service}:${bare[1]}`)
    }
  }
  return actions
}

function tagMatches(pattern: string, tag: string): boolean {
  const expression = `^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`
  return new RegExp(expression).test(tag)
}

function lifecycleSelects(tag: string, patterns: string[], mode: 'and' | 'or'): boolean {
  const hits = patterns.map((pattern) => tagMatches(pattern, tag))
  return mode === 'and' ? hits.every(Boolean) : hits.some(Boolean)
}

function plaintextEnvironmentNames(text: string): string[] {
  const names: string[] = []
  for (const block of text.matchAll(/environment\s*=\s*\[([\s\S]*?)\]/g)) {
    for (const pair of block[1]?.matchAll(
      /\{\s*name\s*=\s*"([^"]+)"\s*,\s*value\s*=\s*"([^"]+)"\s*\}/g,
    ) ?? []) {
      const value = pair[2] ?? ''
      if (/password|secret|token|api[_-]?key/i.test(value)) names.push(pair[1] ?? '')
    }
  }
  return names
}

describe('sanitize CI roles (QVR-146)', () => {
  const release = read(sanitizeDir + 'iam_ci_release.tf')
  const build = read(sanitizeDir + 'iam_ci_build.tf')
  const releaseBlocks = statementBlocks(release)

  it('keeps state access on test and prod and moves the policy address', () => {
    const moved = read('infra/modules/iam_github_role/moved.tf')
    expect(moved).toContain('from = aws_iam_role_policy.state_access')
    expect(moved).toContain('to   = aws_iam_role_policy.state_access[0]')
    expect(read('infra/modules/iam_github_role/variables.tf')).toMatch(
      /variable "enable_state_access"[\s\S]*default\s*=\s*true/,
    )
    expect(read('infra/envs/test/iam_github.tf')).not.toContain('enable_state_access')
    expect(read('infra/envs/prod/iam_github.tf')).not.toContain('enable_state_access')
    expect(build).toMatch(/enable_state_access\s*=\s*false/)
    expect(release).not.toContain('enable_state_access')
  })

  it('drops revision-specific RunTask ARNs and keeps the family form', () => {
    for (const [file, sid] of [
      ['iam_operator.tf', 'RunSanitizeTask'],
      ['reaper.tf', 'RunReapTask'],
    ] as const) {
      const block = statementBlocks(read(sanitizeDir + file)).get(sid) ?? ''
      expect(block, sid).not.toMatch(/aws_ecs_task_definition\.\w+\.arn/)
      expect(block).toContain(':task-definition/')
      expect(block).toContain(':*')
    }
    expect(read(sanitizeDir + 'reaper.tf')).toContain(
      'task_definition_arn = aws_ecs_task_definition.sanitize_reaper.arn',
    )
  })

  it('scopes the release apply grants and registers the stars', () => {
    const describe = releaseBlocks.get('DescribeSanitizeTaskDefinition') ?? ''
    expect(bracketValues(describe, 'actions')).toEqual(['ecs:DescribeTaskDefinition'])
    expect(bracketValues(describe, 'resources')).toEqual(['*'])
    expect(release).not.toContain('ecs:DescribeServices')
    expect(release).not.toContain('ecs:Describe*')

    const register = releaseBlocks.get('RegisterSanitizeTaskDefinitions') ?? ''
    expect(bracketValues(register, 'actions')).toEqual(['ecs:RegisterTaskDefinition'])
    expect(register).not.toContain('"*"')
    expect(register).toContain('task-definition/${local.name_prefix}*"')
    const tag = releaseBlocks.get('TagRegisteredTaskDefinition') ?? ''
    expect(tag).toContain('task-definition/${local.name_prefix}*:*"')

    const deregister = releaseBlocks.get('DeregisterSanitizeTaskDefinition') ?? ''
    expect(bracketValues(deregister, 'actions')).toEqual(['ecs:DeregisterTaskDefinition'])
    expect(bracketValues(deregister, 'resources')).toEqual(['*'])

    expect(tag).toContain('ecs:CreateAction')
    expect(tag).toContain('RegisterTaskDefinition')

    const logGroups = releaseBlocks.get('DescribeLogGroups') ?? ''
    expect(bracketValues(logGroups, 'actions')).toEqual(['logs:DescribeLogGroups'])
    expect(bracketValues(logGroups, 'resources')).toEqual(['*'])
    const refreshLogs = releaseBlocks.get('RefreshLogGroups') ?? ''
    expect(refreshLogs).not.toContain('logs:DescribeLogGroups')
    expect(refreshLogs).toContain('logs:DescribeMetricFilters')
    expect(release).toContain('s3:GetBucketPublicAccessBlock')
    expect(release).not.toContain('s3:GetPublicAccessBlock')
    const schedule = releaseBlocks.get('RefreshReaperSchedule') ?? ''
    expect(bracketValues(schedule, 'actions')).toEqual([
      'scheduler:GetSchedule',
      'scheduler:UpdateSchedule',
    ])
    expect(release).not.toContain('scheduler:ListTagsForResource')
    const vpcAttribute = releaseBlocks.get('DescribeProdVpcAttribute') ?? ''
    expect(bracketValues(vpcAttribute, 'actions')).toEqual(['ec2:DescribeVpcAttribute'])
    expect(vpcAttribute).toContain('data.aws_vpc.prod.arn')
    expect(release).toContain('s3:ListBucket')

    const alarm = releaseBlocks.get('PutHeartbeatAlarm') ?? ''
    expect(bracketValues(alarm, 'actions')).toEqual(['cloudwatch:PutMetricAlarm'])
    expect(bracketValues(alarm, 'resources')).toEqual([
      'aws_cloudwatch_metric_alarm.reap_heartbeat.arn',
    ])

    for (const file of [release, build]) {
      for (const block of statementBlocks(file).values()) {
        for (const action of bracketValues(block, 'actions')) {
          expect(action, action).not.toContain('*')
        }
        if (bracketValues(block, 'resources').includes('*')) {
          for (const action of bracketValues(block, 'actions')) {
            expect(registeredStarActions().has(action), action).toBe(true)
          }
        }
      }
    }
  })

  it('denies repository admin, pepper reads, pack reads, and audit-log reads', () => {
    const policy = read(sanitizeDir + 'ecr_policy.tf')
    const admin = statementBlocks(policy).get('DenyRepoAdminExceptApplier') ?? ''
    expect(admin).toContain('local.ecr_admin_actions')
    for (const action of [
      'ecr:SetRepositoryPolicy',
      'ecr:DeleteRepositoryPolicy',
      'ecr:PutLifecyclePolicy',
      'ecr:DeleteLifecyclePolicy',
      'ecr:PutImageTagMutability',
      'ecr:DeleteRepository',
      'ecr:BatchDeleteImage',
    ]) {
      expect(policy, action).toContain(action)
    }
    expect(admin).toContain('ArnNotLike')
    expect(admin).toContain('var.ecr_applier_arn_pattern')
    expect(policy).not.toContain('NotPrincipal')
    expect(read(sanitizeDir + 'image.tf')).toContain('caller_may_write_repo_policy')
    expect(read(sanitizeDir + 'image.tf')).toContain('module.sanitize_release.role_arn')

    for (const file of [release, build]) {
      expect(file).toContain('deny_deployed_release')
      expect(file).toContain('deny_audit_log_read')
      expect(file).not.toContain('github-actions-deploy-prod')
      expect(file).not.toContain('github-actions-deploy-test')
      expect(file).not.toContain('sts:AssumeRole')
      const kms = statementBlocks(file).get('EcrKms') ?? ''
      expect(kms).toContain('kms:ViaService')
      expect(kms).toContain('ecr.${local.aws_region}.amazonaws.com')
    }
    expect(release).toContain('read_deployed_release')
    expect(build).not.toContain('read_deployed_release')
    expect(build).toContain('module.ecr_test.repository_arn')
    expect(release).toContain('module.ecr.repository_arn')
    const pull = releaseBlocks.get('ReadTestRepository') ?? ''
    expect(pull).not.toContain('ecr:PutImage')
    expect(pull).not.toContain('ecr:TagResource')
    expect(pull).toContain('ecr:BatchCheckLayerAvailability')
    const push = policy.match(/ecr_push_actions = \[([\s\S]*?)\]/)?.[1] ?? ''
    expect(push).not.toContain('ecr:BatchCheckLayerAvailability')
    expect(push).toContain('ecr:PutImage')
    expect(push).toContain('ecr:TagResource')
    const adminList = policy.match(/ecr_admin_actions = \[([\s\S]*?)\]/)?.[1] ?? ''
    expect(adminList).not.toContain('ecr:TagResource')
    expect(read(sanitizeDir + 'cluster.tf')).toContain('ecr:BatchCheckLayerAvailability')

    const simulator = read('infra/ops/sanitize/scripts/policy-simulator.sh')
    expect(simulator).toContain('simulate-custom-policy')
    expect(simulator).toContain('--resource-policy')
    expect(simulator).toContain('ecr get-repository-policy')
    expect(simulator).toContain('ContextKeyName=aws:PrincipalArn')

    const deny = statementBlocks(read(sanitizeDir + 'iam_ci_deny.tf'))
    expect(deny.get('DenyPepperRead') ?? '').toContain('secretsmanager:GetSecretValue')
    expect(deny.get('DenyPackObjectRead') ?? '').toContain('s3:GetObject')
    expect(deny.get('DenyAuditLogRead') ?? '').toContain('logs:GetLogEvents')
    expect(deny.get('DenyAuditLogRead') ?? '').toContain('logs:FilterLogEvents')
    expect(deny.get('DenyIamDbAuth') ?? '').toContain('rds-db:connect')
    for (const block of statementBlocks(release).values()) {
      if (/effect\s*=\s*"Allow"/.test(block)) {
        expect(block).not.toContain('secretsmanager:GetSecretValue')
        expect(block).not.toContain('s3:GetObject"')
        expect(block).not.toContain('logs:GetLogEvents')
      }
    }
  })

  it('selects no pinned tag under either lifecycle reading', () => {
    const policy = read('infra/modules/ecr/main.tf')
    expect(policy).toContain('["sha-*", "branch-*", "v*"]')
    const patterns = ['sha-*', 'branch-*', 'v*']
    for (const mode of ['and', 'or'] as const) {
      expect(
        lifecycleSelects('pinned-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', patterns, mode),
      ).toBe(false)
    }
    expect(lifecycleSelects('sha-abc', patterns, 'or')).toBe(true)
    expect(lifecycleSelects('sha-abc', patterns, 'and')).toBe(false)
    expect(lifecycleSelects('v2026.11.03.1', patterns, 'or')).toBe(true)
    const readme = read('infra/modules/ecr/README.md')
    expect(readme).toContain('AND')
    expect(readme).toContain('pinned-')
  })

  it('trusts the two subjects and attaches no managed policy', () => {
    expect(release).toContain('environment:production:ref:refs/tags/v*')
    expect(build).toContain('environment:test:ref:refs/heads/master')
    expect(release).not.toContain('managed_policy_arns')
    expect(build).not.toContain('managed_policy_arns')
    expect(build).not.toContain('module.ecr.repository_arn')
    expect(build).toContain('module.ecr_test.repository_arn')
  })

  it('fails the deny walk when a pin role omits the document', () => {
    const missing = (files: Record<string, string>) =>
      Object.entries(files)
        .filter(
          ([, text]) =>
            /pin-job|sanitize-release/.test(text) && !text.includes('deny_deployed_release'),
        )
        .map(([path]) => path)
    expect(missing({ 'roles.tf': 'module "sanitize-release" {}' })).toEqual(['roles.tf'])
    expect(missing({ 'roles.tf': 'deny_deployed_release\nmodule "sanitize-release" {}' })).toEqual(
      [],
    )
  })

  it('requires ViaService on the CI kms statements and names the state-key exception', () => {
    for (const [sid, block] of statementBlocks(`${release}\n${build}`)) {
      if (!block.includes('kms:')) continue
      expect(block, sid).toContain('kms:ViaService')
    }
    const stateKey = statementBlocks(read('infra/modules/iam_github_role/main.tf')).get(
      'DecryptStateKms',
    )
    expect(stateKey).toContain('kms:Decrypt')
    expect(stateKey).not.toContain('kms:ViaService')
  })

  it('keeps the applier value on this account and off the stack roles', () => {
    const variables = read(sanitizeDir + 'variables.tf')
    expect(variables).toContain('aws-reserved/sso.amazonaws.com')
    expect(variables).toContain('strcontains(var.ecr_applier_arn_pattern, "?")')
    const image = read(sanitizeDir + 'image.tf')
    expect(image).toContain('ecr_applier_matches_stack_role')
    expect(image).toContain('aws_iam_role.operator.arn')
    expect(read(sanitizeDir + 'cluster.tf')).toContain('create_before_destroy = true')
  })

  it('finds no plaintext secret in a task-definition environment value', () => {
    expect(
      plaintextEnvironmentNames(
        'environment = [{ name = "PLANTED", value = "super-secret-token" }]',
      ),
    ).toEqual(['PLANTED'])
    for (const file of tfFiles('infra/')) {
      expect(plaintextEnvironmentNames(read(`infra/${file}`)), file).toEqual([])
    }
  })
})
