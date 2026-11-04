import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

const scripts = new URL('../../scripts/', import.meta.url)

const envBase = {
  SANITIZE_REAPER_TASK_ROLE_ARN: 'arn:aws:iam::000000000000:role/reaper',
  SANITIZE_OPERATOR_ROLE_ARN: 'arn:aws:iam::000000000000:role/operator',
  SANITIZE_JOB_ROLE_ARN: 'arn:aws:iam::000000000000:role/job',
  SANITIZE_CI_ROLE_ARN: 'arn:aws:iam::000000000000:role/ci',
  SANITIZE_RELEASE_ROLE_ARN: 'arn:aws:iam::000000000000:role/release',
  SANITIZE_ECS_CLUSTER_ARN: 'arn:aws:ecs:us-east-2:000000000000:cluster/sanitize',
  SANITIZE_CLONE_CLUSTER_ARN: 'arn:aws:rds:us-east-2:000000000000:cluster:clone',
  SANITIZE_DEPLOYED_RELEASE_PARAMETER_ARN:
    'arn:aws:ssm:us-east-2:000000000000:parameter/quiver-prod-deployed-release',
  SANITIZE_REPOSITORY_ARN: 'arn:aws:ecr:us-east-2:000000000000:repository/quiver-sanitize',
  SANITIZE_AUDIT_LOG_GROUP_ARN: 'arn:aws:logs:us-east-2:000000000000:log-group:audit',
  SANITIZE_APPLIER_ARN_PATTERN:
    'arn:aws:iam::000000000000:role/aws-reserved/sso.amazonaws.com/*/AWSReservedSSO_Quiver_*',
  SANITIZE_APPLIER_CALLER_ARN:
    'arn:aws:iam::000000000000:role/aws-reserved/sso.amazonaws.com/us-east-2/AWSReservedSSO_Quiver_abc',
}

const awsStubTemplate = `#!/bin/sh
printf '%s\\n' "$*" >> '__LOG__'
mode='__MODE__'
if [ "$1" = iam ] && [ "$2" = get-role ]; then
  if [ "$mode" = missing-role ]; then exit 1; fi
  exit 0
fi
if [ "$mode" = empty-decision ]; then
  printf '%s\\n' '{"EvalDecision":""}'
  exit 0
fi
if [ "$mode" = allow-all ]; then
  printf '%s\\n' '{"EvalDecision":"allowed"}'
  exit 0
fi
if [ "$1" = ecr ] && [ "$2" = get-repository-policy ]; then
  printf '%s\\n' '{"Version":"2012-10-17","Statement":[{"Effect":"Deny","Action":"ecr:SetRepositoryPolicy"}]}'
  exit 0
fi
if [ "$mode" = deny-applier ] && [ "$1" = iam ] && [ "$2" = simulate-custom-policy ]; then
  printf '%s\\n' '{"EvalDecision":"explicitDeny"}'
  exit 0
fi
printf '%s\\n' "$*" | node --input-type=module -e '
const raw = await new Promise((resolve) => {
  const chunks = []
  process.stdin.on("data", (chunk) => chunks.push(chunk))
  process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
})
const line = String(raw)
const action = (line.match(/--action-names (\\S+)/) ?? [])[1] ?? ""
const resource = (line.match(/--resource-arns (\\S+)/) ?? [])[1] ?? ""
const principal = (line.match(/--policy-source-arn (\\S+)/) ?? [])[1] ?? ""
const caller = (line.match(/--caller-arn (\\S+)/) ?? [])[1] ?? ""
const reaper = principal.endsWith("/reaper")
const job = principal.endsWith("/job")
let decision = "implicitDeny"
if (line.includes("simulate-custom-policy")) {
  if (caller.includes("AWSReservedSSO") && line.includes("aws:PrincipalArn")) decision = "allowed"
  if (caller.endsWith("/release")) decision = "explicitDeny"
}
if (action === "ecs:DescribeTasks" && line.includes("ecs:cluster")) decision = "allowed"
if (action === "ecs:StopTask" && line.includes("aws:ResourceTag/quiver:sanitize-run")) decision = "allowed"
if (action === "ecs:TagResource" && line.includes("ecs:CreateAction")) decision = "allowed"
if (action === "ecs:RunTask" && line.includes("aws:RequestTag/quiver:sanitize-run") && line.includes("aws:RequestTag/quiver:run-id") && line.includes("aws:TagKeys")) decision = "allowed"
if (action === "ecs:ListTagsForResource" && resource.includes("task/quiver-sanitize/") && line.includes("ecs:cluster")) decision = "allowed"
if (action === "logs:PutLogEvents" && resource.includes("log-stream:reap/")) decision = "allowed"
if (action === "ssm:GetParameter" && !reaper && !resource.includes("parameter/other")) decision = "allowed"
if (action === "ecr:DescribeImages" && !reaper && !resource.includes("repository/other")) decision = "allowed"
if (action === "rds:AddTagsToResource" && job && line.includes("ContextKeyValues=quiver:ttl,")) decision = "allowed"
process.stdout.write(JSON.stringify({ EvalDecision: decision }) + "\\n")
'
exit 0
`

function stubAws(mode: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'aws-stub-'))
  const log = join(dir, 'args.log')
  const script = awsStubTemplate.replaceAll('__LOG__', log).replaceAll('__MODE__', mode)
  writeFileSync(join(dir, 'aws'), script, { mode: 0o755 })
  return dir
}

function runSimulator(mode: string) {
  const dir = stubAws(mode)
  const result = spawnSync('bash', [new URL('policy-simulator.sh', scripts).pathname], {
    env: { ...process.env, ...envBase, PATH: `${dir}:${process.env.PATH ?? ''}` },
    encoding: 'utf8',
  })
  return { ...result, log: join(dir, 'args.log') }
}

describe('policy simulator', () => {
  it('prints pass only when every case is decided', () => {
    const result = runSimulator('pass')
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('policy-simulator: pass')
    const log = readFileSync(result.log, 'utf8')
    const lines = log.split('\n')
    const reaper = lines.filter((line) => line.includes('/reaper'))
    for (const action of [
      'ssm:GetParameter',
      'ecr:DescribeImages',
      'ecs:DescribeTaskDefinition',
      'ecs:ListTagsForResource',
    ]) {
      expect(
        reaper.some((line) => line.includes(action)),
        action,
      ).toBe(true)
    }
    const runs = log.split('\n').filter((line) => line.includes('ecs:RunTask'))
    expect(runs).toHaveLength(2)
    expect(runs[0]).not.toContain('aws:RequestTag/quiver:sanitize-run')
    expect(runs[1]).toContain('aws:RequestTag/quiver:sanitize-run')
    expect(runs[1]).toContain('aws:RequestTag/quiver:run-id')
    expect(runs[1]).toContain('aws:TagKeys')
    expect(runs[1]).toContain('ecs:cluster')
    for (const line of log
      .split('\n')
      .filter((line) => line.includes('simulate-principal-policy'))) {
      expect(line).toContain('aws:RequestedRegion')
      expect(line).toContain('us-east-2')
    }
    const custom = lines.filter((line) => line.includes('simulate-custom-policy'))
    expect(custom).toHaveLength(2)
    for (const line of custom) {
      expect(line).toContain('ContextKeyName=aws:PrincipalArn')
    }
    expect(custom.some((line) => line.includes('AWSReservedSSO_Quiver_abc'))).toBe(true)
    expect(custom.some((line) => line.includes('/release'))).toBe(true)
    expect(log).toContain('ecr get-repository-policy')
  })

  it('prints fail when the applier is denied', () => {
    const result = runSimulator('deny-applier')
    expect(result.status).not.toBe(0)
    expect(result.stdout).toContain('policy-simulator: fail')
  })

  it('prints fail when a decision is empty or every call is allowed', () => {
    for (const mode of ['empty-decision', 'allow-all']) {
      const result = runSimulator(mode)
      expect(result.status, mode).not.toBe(0)
      expect(result.stdout, mode).toContain('policy-simulator: fail')
    }
  })

  it('prints fail when a role is missing', () => {
    const result = runSimulator('missing-role')
    expect(result.status).not.toBe(0)
    expect(result.stdout).toContain('policy-simulator: fail')
  })
})

function runTrail(mode: string) {
  const dir = mkdtempSync(join(tmpdir(), 'trail-stub-'))
  writeFileSync(
    join(dir, 'aws'),
    `#!/bin/sh
mode='${mode}'
if [ "$mode" = error ]; then exit 1; fi
if [ "$1" = cloudtrail ] && [ "$2" = describe-trails ]; then
  if [ "$mode" = empty ]; then printf '\\n'; exit 0; fi
  printf '%s\\n' org-trail
  exit 0
fi
if [ "$mode" = exclude-ssm ]; then
  printf '%s\\n' '{"AdvancedEventSelectors":[{"FieldSelectors":[{"Field":"eventCategory","Equals":["Management"]},{"Field":"eventSource","NotEquals":["ssm.amazonaws.com"]}]}]}'
  exit 0
fi
printf '%s\\n' '{"EventSelectors":[{"IncludeManagementEvents":true}]}'
exit 0
`,
    { mode: 0o755 },
  )
  return spawnSync('sh', [new URL('org-trail-check.sh', scripts).pathname], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` },
    encoding: 'utf8',
  })
}

describe('org trail check', () => {
  it('prints fail when the trail is missing, the call errors, or SSM is excluded', () => {
    for (const mode of ['empty', 'error', 'exclude-ssm']) {
      const result = runTrail(mode)
      expect(result.status, mode).not.toBe(0)
      expect(result.stdout, mode).toContain('org-trail: fail')
    }
  })

  it('prints pass when management events are recorded and SSM is included', () => {
    const result = runTrail('pass')
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('org-trail: pass')
  })
})
