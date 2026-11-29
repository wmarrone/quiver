import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../..', import.meta.url)

function read(rel: string): string {
  return readFileSync(new URL(rel, root), 'utf8')
}

function job(text: string, id: string): string {
  const parts = text.split(/\n(?= {2}[a-z0-9-]+:)/)
  return parts.find((part) => part.startsWith(`  ${id}:`)) ?? ''
}

describe('sanitize image workflow', () => {
  const image = read('.github/workflows/sanitize-image.yml')
  const release = read('.github/workflows/release-prod.yml')
  const pullRequest = read('.github/workflows/ci-pr.yml')
  const deployTest = read('.github/workflows/deploy-test.yml')

  it('builds on master after the integration suite and tags only after the check', () => {
    expect(image).toContain('branches: [master]')
    expect(image).toContain('workflow_dispatch')
    expect(image).not.toMatch(/paths:/)
    expect(image).toContain('cancel-in-progress: false')
    expect(job(image, 'sanitize-build')).toContain('needs: sanitize-integration')
    expect(job(image, 'sanitize-integration')).toContain('needs: gate')
    expect(image).toContain('environment: test')
    expect(image).toContain('timeout-minutes: 60')
    expect(image).toContain('--provenance=mode=max')
    expect(image).toContain('type=registry,name=${REPO},push-by-digest=true')
    expect(image).toContain('imagetools create')
    expect(image.indexOf('Push the candidate untagged')).toBeLessThan(
      image.indexOf('Tag the checked image'),
    )
    expect(image.indexOf('Prepare the scratch schema')).toBeLessThan(
      image.indexOf('configure-aws-credentials'),
    )
    expect(image).toContain('vars.AWS_SANITIZE_BUILD_ROLE_ARN')
    expect(image).not.toContain('arn:aws')
    expect(image).not.toContain('secrets.')
    expect(image).not.toContain('actions: write')
    expect(job(image, 'gate')).toContain('contents: read')
    expect(job(image, 'gate')).not.toContain('id-token')
    expect(job(image, 'sanitize-build')).toContain('id-token: write')
    for (const command of [
      'pnpm lint',
      'pnpm typecheck',
      'pnpm migration:lint',
      'pnpm build',
      'test:integration',
      'generate:image-schema -- --check',
      'src/pin/imageSchema.integration.test.ts',
      'src/schema-coverage/safeTablePhi.integration.test.ts',
      'src/schema-coverage/realSchema.integration.test.ts',
      'infra/ops/sanitize/ci/realSchemaRoundTrip.sh',
      'src/sanitizeConnection.realSchema.integration.test.ts',
    ]) {
      expect(image, command).toContain(command)
      expect(pullRequest, command).toContain(command)
    }
    expect(image).toContain('pnpm test')
    expect(pullRequest).toContain('pnpm --filter @quiver/api test --shard=')
    expect(pullRequest).toContain('pnpm --filter @quiver/web test --shard=')
    expect(pullRequest).toContain('turbo run test --continue')
    expect(pullRequest).toContain('pnpm --filter @quiver/api test:coverage')
    expect(job(pullRequest, 'validate')).not.toContain('test --shard')
    expect(job(pullRequest, 'validate')).not.toContain('test:coverage')
    expect(job(image, 'sanitize-build')).toContain('## sanitize-build')
    expect(image).not.toContain('continue-on-error')
    expect(deployTest).not.toContain('sanitize-build')
    expect(deployTest).not.toContain('quiver-sanitize')
  })

  it('splits verify from the API release and pins from a saved plan', () => {
    const verify = job(release, 'verify')
    const api = job(release, 'release')
    const pin = job(release, 'pin')
    expect(verify.indexOf('Validate calver tag shape')).toBeLessThan(
      verify.indexOf('configure-aws-credentials'),
    )
    expect(verify.indexOf('Tag commit must be on master')).toBeLessThan(
      verify.indexOf('configure-aws-credentials'),
    )
    expect(verify.indexOf('pnpm install --frozen-lockfile')).toBeLessThan(
      verify.indexOf('configure-aws-credentials'),
    )
    expect(pin.indexOf('pnpm install --frozen-lockfile')).toBeLessThan(
      pin.indexOf('configure-aws-credentials'),
    )
    expect(api.indexOf('pnpm install --frozen-lockfile')).toBeLessThan(
      api.indexOf('configure-aws-credentials'),
    )
    const pinCheck = pin.indexOf('SANITIZE_RELEASE_ACTION: check')
    const pinLogin = pin.indexOf('amazon-ecr-login')
    const pinPromote = pin.indexOf('SANITIZE_RELEASE_ACTION: promote')
    expect(pinCheck).toBeGreaterThan(pin.indexOf('configure-aws-credentials'))
    expect(pinCheck).toBeLessThan(pinLogin)
    expect(pinLogin).toBeLessThan(pin.indexOf('setup-buildx-action'))
    expect(pin.indexOf('setup-buildx-action')).toBeLessThan(pinPromote)
    expect(verify).toContain('actions: read')
    expect(verify).toContain('id-token: write')
    expect(verify).toContain('contents: read')
    expect(verify).not.toContain('actions: write')
    expect(verify).toContain('GH_TOKEN: ${{ github.token }}')
    expect(verify).toContain('git fetch --force')
    expect(verify).toContain('environment: production')
    expect(api).toContain('environment: production')
    expect(pin).toContain('environment: production')
    expect(api).not.toContain('actions: read')
    expect(pin).not.toContain('actions: read')
    expect(api).not.toContain('actions: write')
    expect(pin).not.toContain('actions: write')
    const integration = job(image, 'sanitize-integration')
    expect(integration).toContain('contents: read')
    expect(integration).not.toContain('id-token')
    expect(integration).not.toContain('actions:')
    const suite = (text: string): string[] =>
      [
        ...job(text, 'sanitize-integration').matchAll(
          /src\/[A-Za-z0-9_./-]+\.ts|infra\/ops\/sanitize\/ci\/realSchemaRoundTrip\.sh/g,
        ),
      ]
        .map((match) => match[0])
        .sort()
    const golden = 'src/testSetup/goldenHarness.integration.test.ts'
    const shared = (names: string[]) => names.filter((name) => name !== golden)
    expect(shared(suite(image))).toEqual(shared(suite(pullRequest)))
    expect(suite(pullRequest)).toContain(golden)
    expect(suite(image)).not.toContain(golden)
    expect(suite(image).length).toBeGreaterThan(3)
    const deploying = api.slice(
      api.indexOf('Record the deploying release'),
      api.indexOf('Run migrations'),
    )
    expect(api.indexOf('Record the deploying release')).toBeLessThan(api.indexOf('Run migrations'))
    expect(deploying).not.toContain('rollback')
    expect(api).toContain('SANITIZE_APPLIED_REVISION')
    expect(api).toContain('needs: verify')
    expect(api).not.toContain('needs: [verify, release]')
    expect(pin).toContain('needs: [verify, release]')
    expect(release.indexOf('Bind the sanitize image')).toBeLessThan(
      release.indexOf('Deploy web bundle'),
    )
    expect(release.indexOf('Bind the sanitize image')).toBeLessThan(
      release.indexOf('Run migrations'),
    )
    expect(pin).toContain('terraform init -backend-config=backend.hcl')
    expect(pin).toContain('TF_VAR_operator_trust_role_arns')
    expect(pin).toContain('TF_VAR_break_glass_role_arns')
    expect(pin).toContain('TF_VAR_ecr_applier_arn_pattern')
    expect(release).toContain('vars.AWS_SANITIZE_RELEASE_ROLE_ARN')
    expect(release).toContain('vars.AWS_DEPLOY_PROD_ROLE_ARN')
    expect(release.match(/arn:aws:iam::/g)).toHaveLength(1)
    expect(release).toContain('quiver-deploy-management')
    expect(release).not.toMatch(/docker build(\s|$)|buildx build/)
    expect(release.split('sha-\\($sha)').length - 1).toBe(1)
    expect(pin).toContain('> "${RUNNER_TEMP}/sanitize-plan.txt"')
    expect(pin).toContain('> "${RUNNER_TEMP}/sanitize-apply.txt"')
    expect(pin).toContain('pinned revision')
    expect(pin).toContain('SANITIZE_IMAGE_SOURCE')
    expect(pin).toContain('SANITIZE_LIVE_TAGS')
    expect(pin).toContain('--live-digest')
    expect(pin).toContain('--lagging-digest')
    expect(pin).toContain('SANITIZE_PRIOR_DIGEST')
    expect(pin).toContain('SANITIZE_PRIOR_TAGS')
    expect(pin).not.toContain('SANITIZE_PRIOR_PINNED')
    expect(image.split('\n')).toContain('permissions: {}')
    expect(release.split('\n')).toContain('permissions: {}')
    expect(image).not.toContain('workflow_call')
    expect(release).not.toContain('workflow_call')
    expect(image).not.toMatch(/uses:\s+\.\/\.github\/workflows\//)
    expect(release).not.toMatch(/uses:\s+\.\/\.github\/workflows\//)
    expect(job(release, 'verify')).not.toBe('')
    expect(job(release, 'pin')).not.toBe('')
    expect(job(image, 'sanitize-build')).not.toBe('')
    expect(pin).toContain('|---|---|')
    expect(job(image, 'sanitize-build')).toContain('-e DB_NAME=sanitize_ci_scratch')
    expect(job(image, 'sanitize-build')).toContain('-e DB_NAME=sanitize_ci_short')
    expect(job(image, 'sanitize-build')).toContain('-e SANITIZE_DATABASE=sanitize_ci_scratch')
    expect(job(image, 'sanitize-build')).toContain('-e DB_SSL_CA_PATH=')
    expect(job(image, 'sanitize-build')).toContain('--user 0:0 --entrypoint chmod')
    expect(job(image, 'sanitize-build')).toContain('-R a+rX /pack')
    expect(job(image, 'sanitize-build')).not.toContain('chmod -R a+rX "$pack"')
    expect(job(image, 'sanitize-build')).toContain('attestation inspect failed')
    expect(job(image, 'sanitize-build')).not.toContain('|| true')
    const pinCli = read('infra/ops/sanitize/ci/sanitizeDeployedReleaseCli.ts')
    const checkBranch = pinCli.slice(
      pinCli.indexOf("action === 'check'"),
      pinCli.indexOf("action === 'promote'"),
    )
    expect(checkBranch).toContain('steadyReleaseDecision')
    expect(checkBranch).not.toContain('existingTag')
    expect(checkBranch).not.toContain('PutParameter')
    expect(checkBranch).not.toContain('createTag')
    expect(pinCli).toContain('sourceRepository')
    expect(pinCli).toContain("repositoryUri('quiver-sanitize')")
    expect(pinCli).not.toContain("repositoryUri('quiver-sanitize-test')")
    expect(pinCli).toContain('imagetools')
    expect(read('infra/modules/ecr_applier_match/tests/match.tftest.hcl')).not.toContain(
      'aws_iam_session_context',
    )
    expect(release).toContain('sanitize pin behind API (API-only rollback)')
    expect(pin).not.toContain('hipaa_aws_profile')
    const scriptLines = release.split('\n').filter((line) => line.includes('tsx ci/'))
    expect(scriptLines.every((line) => !line.includes('${{'))).toBe(true)
  })
})

describe('sanitize CI trust', () => {
  const moduleText = read('infra/modules/iam_github_role/main.tf')
  const build = read('infra/envs/sanitize/iam_ci_build.tf')
  const release = read('infra/envs/sanitize/iam_ci_release.tf')

  function workflowRef(text: string): string {
    const match = text.match(
      /job_workflow_ref\s*=\s*"(\$\{var\.github_org\}\/\$\{var\.github_repo\}\/[^"]+)"/,
    )
    return match?.[1] ?? ''
  }

  it('pins each sanitize role to its own workflow file', () => {
    expect(workflowRef(build)).toBe(
      '${var.github_org}/${var.github_repo}/.github/workflows/sanitize-image.yml@refs/heads/master',
    )
    expect(workflowRef(release)).toBe(
      '${var.github_org}/${var.github_repo}/.github/workflows/release-prod.yml@refs/tags/v*',
    )
    expect(workflowRef(build)).not.toContain('repo:')
    const claim = moduleText.slice(moduleText.indexOf('job_workflow_ref'))
    expect(claim).toContain('StringLike')
    expect(claim).not.toContain('StringEquals')
    expect(moduleText).toContain('var.job_workflow_ref == null ? [] : [var.job_workflow_ref]')
    expect(read('infra/envs/test/iam_github.tf')).not.toContain('job_workflow_ref')
    expect(read('infra/envs/prod/iam_github.tf')).not.toContain('job_workflow_ref')
  })
})

describe('sanitize image build output', () => {
  it('keeps test helpers out of the image compilation', () => {
    const config = JSON.parse(read('infra/ops/sanitize/tsconfig.build.json')) as {
      include: string[]
      exclude: string[]
      compilerOptions: { rootDir: string }
    }
    expect(config.include).toEqual(['src'])
    expect(config.compilerOptions.rootDir).toBe('src')
    expect(config.exclude).toContain('src/testSetup/**')
  })
})
