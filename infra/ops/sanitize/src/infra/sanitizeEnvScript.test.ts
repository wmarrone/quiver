import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// QVR-256 slice 8 (T5). The helper prints the start variables from six named Terraform outputs.
// It must not read anything else, print a secret, or dump the whole output set.

const root = new URL('../../../../..', import.meta.url)
const scriptPath = new URL('scripts/cd/sanitize-env.sh', root).pathname
const script = readFileSync(scriptPath, 'utf8')
const code = script
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .join('\n')

const OUTPUTS = [
  'cluster_arn',
  'task_definition_family',
  'private_subnet_ids',
  'task_security_group_id',
  'audit_log_group_name',
  'distribution_bucket_name',
]

const TERRAFORM_STUB = `#!/bin/sh
printf 'terraform %s\\n' "$*" >> "$STUB_LOG"
printf 'profile %s\\n' "$AWS_PROFILE" >> "$STUB_LOG"
case "$*" in
  *"output -raw cluster_arn") printf '%s' 'cluster-value' ;;
  *"output -raw task_definition_family") printf '%s' 'family-value' ;;
  *"output -json private_subnet_ids") printf '%s' '["subnet-a","subnet-b"]' ;;
  *"output -raw task_security_group_id") printf '%s' 'sg-value' ;;
  *"output -raw audit_log_group_name") printf '%s' '/audit/group' ;;
  *"output -raw distribution_bucket_name") printf '%s' 'bucket value' ;;
  *) echo "unexpected terraform call: $*" >&2; exit 9 ;;
esac
`

const AWS_STUB = `#!/bin/sh
printf 'aws %s\\n' "$*" >> "$STUB_LOG"
printf 'profile %s\\n' "$AWS_PROFILE" >> "$STUB_LOG"
case "$*" in
  "sts get-caller-identity --query Arn --output text") printf '%s\\n' 'arn:aws:sts::000000000000:assumed-role/operator/session' ;;
  *) echo "unexpected aws call: $*" >&2; exit 9 ;;
esac
`

function run(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-env-'))
  const log = join(dir, 'calls.log')
  writeFileSync(log, '')
  writeFileSync(join(dir, 'terraform'), TERRAFORM_STUB, { mode: 0o755 })
  writeFileSync(join(dir, 'aws'), AWS_STUB, { mode: 0o755 })
  const result = spawnSync('bash', [scriptPath], {
    env: { PATH: `${dir}:${process.env.PATH ?? ''}`, HOME: dir, STUB_LOG: log, ...env },
    encoding: 'utf8',
  })
  return { ...result, calls: readFileSync(log, 'utf8') }
}

describe('sanitize-env helper (QVR-256 slice 8)', () => {
  it('prints the six values as export lines, with the subnets joined by commas', () => {
    const result = run({ SANITIZE_MGMT_PROFILE: 'mgmt' })
    expect(result.status).toBe(0)
    expect(result.stdout.trim().split('\n')).toEqual([
      "export SANITIZE_ECS_CLUSTER='cluster-value'",
      "export SANITIZE_TASK_DEFINITION='family-value'",
      "export SANITIZE_SUBNETS='subnet-a,subnet-b'",
      "export SANITIZE_SECURITY_GROUPS='sg-value'",
      "export SANITIZE_AUDIT_LOG_GROUP='/audit/group'",
      "export SANITIZE_DISTRIBUTION_BUCKET='bucket value'",
    ])
  })

  it('reads only the six named outputs with the management profile, and never calls AWS without a profile', () => {
    const result = run({ SANITIZE_MGMT_PROFILE: 'mgmt' })
    const calls = result.calls.split('\n').filter((line) => line.startsWith('terraform '))
    expect(calls).toHaveLength(OUTPUTS.length)
    for (const name of OUTPUTS) {
      expect(
        calls.some((line) => line.endsWith(` ${name}`)),
        name,
      ).toBe(true)
    }
    expect(result.calls).not.toMatch(/terraform .*output( -json)?$/m)
    expect(
      result.calls
        .split('\n')
        .filter((line) => line.startsWith('profile '))
        .every((line) => line === 'profile mgmt'),
    ).toBe(true)
    expect(result.calls).not.toContain('aws ')
    expect(result.stdout).not.toContain('SANITIZE_OPERATOR_ARN')
  })

  it('derives the operator ARN from the operator profile session when one is named', () => {
    const result = run({
      SANITIZE_MGMT_PROFILE: 'mgmt',
      SANITIZE_OPERATOR_PROFILE: 'operator-profile',
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(
      "export SANITIZE_OPERATOR_ARN='arn:aws:sts::000000000000:assumed-role/operator/session'",
    )
    expect(result.calls).toContain('profile operator-profile')
  })

  it('refuses without a management profile, before it runs anything', () => {
    const result = run({})
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('SANITIZE_MGMT_PROFILE')
    expect(result.calls).toBe('')
    expect(result.stdout).toBe('')
  })

  it('stops when an output cannot be read, and prints no partial line for it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-env-fail-'))
    writeFileSync(join(dir, 'terraform'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    writeFileSync(join(dir, 'aws'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    const result = spawnSync('bash', [scriptPath], {
      env: { PATH: `${dir}:${process.env.PATH ?? ''}`, HOME: dir, SANITIZE_MGMT_PROFILE: 'mgmt' },
      encoding: 'utf8',
    })
    expect(result.status).not.toBe(0)
    expect(result.stdout).toBe('')
  })

  it('has no secret read, no whole-output dump, and no hard-coded profile or account', () => {
    expect(script).toContain('set -euo pipefail')
    expect(code).not.toMatch(/terraform[^\n]*output\s*(-json)?\s*(\$|"|\n|$)/)
    expect(code).not.toMatch(/pepper|secretsmanager|get-secret-value|printenv|\benv\b\s*\|/i)
    expect(code).not.toMatch(/\b\d{12}\b/)
    expect(code).not.toMatch(/arn:aws/)
    for (const name of OUTPUTS) expect(script, name).toContain(name)
    const pkg = readFileSync(new URL('package.json', root), 'utf8')
    expect(pkg).toContain('"tf:sanitize-env": "bash scripts/cd/sanitize-env.sh"')
  })
})
