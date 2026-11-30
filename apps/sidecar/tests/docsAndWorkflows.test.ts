// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = path.resolve(process.cwd(), '../..')

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8')
}

function listFiles(relDir: string, filter: (name: string) => boolean): string[] {
  const full = path.join(REPO_ROOT, relDir)
  return readdirSync(full)
    .filter(filter)
    .map((name) => path.join(relDir, name))
}

describe('CI/CD workflow, S3 bolt/* protection, Terraform, and docs invariants (QVR-243-AC6a, AC5c)', () => {
  it('protects /bolt/* in every workflow and scripts/cd file that syncs or deletes from the web bucket (Bob #2)', () => {
    const candidates = [
      ...listFiles('.github/workflows', (name) => name.endsWith('.yml') || name.endsWith('.yaml')),
      ...listFiles('scripts/cd', (name) => !name.startsWith('.')),
    ]

    for (const rel of candidates) {
      const content = readRepoFile(rel)
      // Check every s3 sync targeting WEB_BUCKET with --delete includes --exclude "bolt/*"
      const syncBlocks =
        content.match(/aws\s+s3\s+sync[\s\S]*?(?=\n\s*\n|\n\s*aws\s|\n\s*-|\n\s*$)/g) ?? []
      for (const block of syncBlocks) {
        if (block.includes('WEB_BUCKET') && block.includes('--delete')) {
          expect(block, `${rel} web-bucket sync must exclude bolt/*`).toContain(
            '--exclude "bolt/*"',
          )
        }
      }
      // No s3 rm targeting WEB_BUCKET without --exclude "bolt/*"
      const rmBlocks =
        content.match(/aws\s+s3\s+rm[\s\S]*?(?=\n\s*\n|\n\s*aws\s|\n\s*-|\n\s*$)/g) ?? []
      for (const block of rmBlocks) {
        if (block.includes('WEB_BUCKET')) {
          expect(block, `${rel} web-bucket rm must exclude bolt/*`).toContain('--exclude "bolt/*"')
        }
      }
    }
  })

  it('enforces Bolt publish ordering, BH243P-2 verify-before-key-fetch, Cache-Control, and verify-published.mjs', () => {
    for (const [workflowPath, secretId, updatesUrl] of [
      [
        '.github/workflows/deploy-test.yml',
        'quiver/test/sidecar-signing-key',
        'https://app.arwaud.com/bolt/updates.xml',
      ],
      [
        '.github/workflows/release-prod.yml',
        'quiver/prod/sidecar-signing-key',
        'https://app.arrowaud.io/bolt/updates.xml',
      ],
    ] as const) {
      const text = readRepoFile(workflowPath)
      const webGuardIdx = text.indexOf('test ! -e apps/web/dist/bolt')
      const spaSyncIdx = text.indexOf('--exclude "bolt/*"')
      const verifyBundleIdx = text.indexOf('verify:bundle')
      const getSecretIdx = text.indexOf(`--secret-id "${secretId}"`)
      const packageIdx = text.indexOf('package-crx.mjs')
      const crxUploadIdx = text.indexOf('application/x-chrome-extension')
      const xmlUploadIdx = text.indexOf('application/xml')
      const verifyPublishedIdx = text.indexOf('verify-published.mjs')

      expect(webGuardIdx, `${workflowPath} web bolt guard`).toBeGreaterThan(-1)
      expect(spaSyncIdx, `${workflowPath} spa sync exclude`).toBeGreaterThan(webGuardIdx)
      expect(verifyBundleIdx, `${workflowPath} verify:bundle after SPA sync`).toBeGreaterThan(
        spaSyncIdx,
      )
      expect(
        getSecretIdx,
        `${workflowPath} key fetch strictly after verify:bundle (BH243P-2)`,
      ).toBeGreaterThan(verifyBundleIdx)
      expect(packageIdx).toBeGreaterThan(getSecretIdx)
      expect(crxUploadIdx).toBeGreaterThan(packageIdx)
      expect(xmlUploadIdx, `${workflowPath} .crx uploaded before updates.xml`).toBeGreaterThan(
        crxUploadIdx,
      )
      expect(verifyPublishedIdx).toBeGreaterThan(xmlUploadIdx)

      expect(text).toContain('public, max-age=31536000, immutable')
      expect(text).toContain('public, max-age=60, s-maxage=300')
      expect(text).toContain(updatesUrl)
      expect(text).toContain('chmod 600')
      expect(text).toContain('if: always()')
    }

    // ci-pr.yml verifies all 3 targets, fail-closed CI without SIDECAR_TARGET, and web bolt guard
    const ciPr = readRepoFile('.github/workflows/ci-pr.yml')
    expect(ciPr).toContain('SIDECAR_TARGET: dev')
    expect(ciPr).toContain('SIDECAR_TARGET=test')
    expect(ciPr).toContain('SIDECAR_TARGET=prod')
    expect(ciPr).toContain('test ! -e apps/web/dist/bolt')
  })

  it('enforces BH243P-1 Terraform signing-key resource policy, task-role exclusion, and test inline Deny', () => {
    const secretsMain = readRepoFile('infra/modules/secrets/main.tf')
    const secretsOutputs = readRepoFile('infra/modules/secrets/outputs.tf')
    const testSecrets = readRepoFile('infra/envs/test/secrets.tf')
    const prodSecrets = readRepoFile('infra/envs/prod/secrets.tf')
    const testIam = readRepoFile('infra/envs/test/iam_github.tf')

    expect(secretsMain).toContain('resource "aws_secretsmanager_secret" "sidecar_signing_key"')
    expect(secretsMain).toContain(
      'resource "aws_secretsmanager_secret_policy" "sidecar_signing_key"',
    )
    expect(secretsMain).toContain('AllowChannelDeployRoleRead')
    expect(secretsMain).toContain('DenyGetSecretValueExceptChannelDeployRole')
    expect(secretsMain).toContain('ArnNotEquals')
    expect(secretsMain).toContain('aws:PrincipalArn')

    // Excluded from all_secret_arns_for_iam (zero ECS API task role access)
    const allSecretBlock = secretsOutputs.slice(
      secretsOutputs.indexOf('output "all_secret_arns_for_iam"'),
    )
    expect(allSecretBlock).not.toContain('sidecar_signing_key')

    expect(testSecrets).toContain('module.iam_deploy_test_role.role_arn')
    expect(prodSecrets).toContain('module.iam_deploy_prod_role.role_arn')
    expect(testIam).toContain('DenyProdSidecarSigningKey')
    expect(testIam).toContain('secret:quiver/prod/sidecar-signing-key*')
  })

  it('keeps sidecar docs accurate, repo-only, and @quiver/types type-only (QVR-243-AC6a, AC5c)', () => {
    const readme = readRepoFile('apps/sidecar/README.md')
    expect(readme).not.toContain('Not on `deploy-test`')
    expect(readme).not.toContain('`extras` is separate')
    expect(readme).toContain('apps/sidecar/dist')
    expect(readme).toContain("Suno user isn't checked yet")
    expect(readme).toContain('Not you? Sign out of Quiver.')

    const opsDoc = readRepoFile('docs/sidecar-security-and-operations.md')
    expect(opsDoc).toContain("the Suno user isn't checked yet")
    expect(opsDoc).toContain('Lost or Compromised Prod Signing Key Recovery')
    expect(opsDoc).toContain('noncurrent_days = 30')
    expect(opsDoc).toContain('prod` extension ONLY')
    expect(opsDoc).toContain('ExtensionInstallForcelist')
    expect(opsDoc).toContain('ExtensionInstallBlocklist')
    expect(opsDoc).toContain('Never describe `host_permissions` as a path limit')

    // Repo-only doc MUST NOT be in operator-docs manifest
    const manifest = readRepoFile('apps/api/src/operatorDocs/manifest.ts')
    expect(manifest).not.toContain('sidecar-security-and-operations')

    // Sidecar package.json uses @quiver/types strictly in devDependencies (never runtime or @quiver/api-client)
    const pkg = JSON.parse(readRepoFile('apps/sidecar/package.json')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    expect(pkg.dependencies).toBeUndefined()
    expect(pkg.devDependencies?.['@quiver/types']).toBe('workspace:*')
    expect(pkg.devDependencies?.['@quiver/api-client']).toBeUndefined()
    expect(pkg.devDependencies?.zod).toBeUndefined()

    // arrowContract.ts imports @quiver/types strictly via `import type`
    const contractSrc = readRepoFile('apps/sidecar/src/arrowContract.ts')
    expect(contractSrc).toMatch(/import\s+type\s*\{[\s\S]*?\}\s*from\s*'@quiver\/types'/)
    expect(contractSrc).not.toMatch(/import\s+(?!type\b)[\s\S]*?from\s*'@quiver\/types'/)
  })
})
