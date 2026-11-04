import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EXPECTED_TEST_ENV, prodGrant, testEnvLock } from '../testSetup/tfLockCatalog.js'
import {
  bracketValues,
  documentBlock,
  read,
  registeredStarActions,
  sanitizeDir,
  statementBlocks,
  tfFiles,
} from '../testSetup/tfText.js'

const root = new URL('../../../../..', import.meta.url)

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
