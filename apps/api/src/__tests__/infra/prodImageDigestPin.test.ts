import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../../')

function read(rel: string): string {
  return readFileSync(path.join(repoRoot, rel), 'utf8')
}

const imageConsumers = [
  'infra/envs/prod/ecs_service.tf',
  'infra/envs/prod/sftp_relay.tf',
  'infra/envs/prod/suno_split.tf',
  'infra/envs/prod/sage_publish.tf',
  'infra/envs/prod/cdr_harvest.tf',
  'infra/envs/prod/vcp_precompute.tf',
]

describe('prod ECS image digest pin', () => {
  it('refuses a local prod apply with a null digest unless allow_bootstrap_image', () => {
    const vars = read('infra/envs/prod/variables.tf')
    expect(vars).toMatch(/variable\s+"allow_bootstrap_image"/)
    expect(vars).toMatch(/default\s+=\s+false/)
    const pin = read('infra/envs/prod/image_digests.tf')
    expect(pin).toMatch(/terraform_data"\s+"require_prod_image_digests"/)
    expect(pin).toMatch(/var\.allow_bootstrap_image/)
    expect(pin).toMatch(/var\.api_image_digest\s+!=\s+null/)
    expect(pin).toMatch(/var\.sftp_relay_image_digest\s+!=\s+null/)
  })

  it('image-consuming modules depend_on the digest pin so -target cannot skip it', () => {
    for (const rel of imageConsumers) {
      expect(read(rel), rel).toContain('depends_on = [terraform_data.require_prod_image_digests]')
    }
  })

  it('release-prod passes the live SFTP digest so tagged applies cannot retag the relay to :bootstrap', () => {
    const yml = read('.github/workflows/release-prod.yml')
    expect(yml).toContain('ecs-running-image-digest.sh')
    expect(yml).toContain('-var "sftp_relay_image_digest=${SFTP_RELAY_IMAGE_DIGEST}"')
    expect(yml).toContain('-var "api_image_digest=${IMAGE_DIGEST}"')
  })

  it('pnpm release tells the operator to sync tfvars after GHA, and agents have a pointer', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    expect(pkg.scripts['tf:sync-prod-digests']).toBe('bash scripts/cd/sync-prod-image-digests.sh')
    expect(read('scripts/release/tag.sh')).toContain('pnpm tf:sync-prod-digests')
    expect(read('AGENTS.md')).toMatch(/Local prod Terraform/)
    expect(read('AWS_ARCHITECTURE.md')).toContain('pnpm tf:sync-prod-digests')
    expect(read('docs/sftp-relay-operations.md')).toContain('pnpm tf:sync-prod-digests')
  })

  it('tf:sync-prod-digests pins us-east-2 and rewrites an unquoted null digest', () => {
    const sh = read('scripts/cd/sync-prod-image-digests.sh')
    expect(sh).toMatch(/export AWS_REGION=us-east-2/)
    expect(sh).toContain('unquoted_null')
    expect(sh).toContain('=\\s*null')
    expect(read('scripts/cd/ecs-running-image-digest.sh')).toContain('AWS_REGION:-us-east-2')
  })

  it('tf:sync-prod-digests uses hipaa_aws_profile even when AWS_PROFILE is already set', () => {
    const sh = read('scripts/cd/sync-prod-image-digests.sh')
    expect(sh).toContain('hipaa_aws_profile')
    expect(sh).toContain('419022575367')
    expect(sh).toMatch(/ignoring AWS_PROFILE=/)
    expect(sh).not.toMatch(/if \[ -z "\$\{AWS_PROFILE:-\}" \]/)
  })
})
