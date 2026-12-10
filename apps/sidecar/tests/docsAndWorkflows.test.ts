// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = path.resolve(process.cwd(), '../..')

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8')
}

const WEB_BUCKET_TARGET = /\bWEB_BUCKET\b|s3:\/\/[^\s"']*web[^\s"']*/i
const HAS_DELETE_FLAG = /(?:^|\s)--delete(?:\s|$)/
const HAS_BOLT_EXCLUDE = /--exclude(?:=|\s+)(?:["']bolt\/\*["']|bolt\/\*)(?:\s|$)/

function listFilesRecursive(relDir: string, filter: (name: string) => boolean): string[] {
  const full = path.join(REPO_ROOT, relDir)
  const out: string[] = []
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const rel = path.join(relDir, entry.name)
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(rel, filter))
    } else if (filter(entry.name)) {
      out.push(rel)
    }
  }
  return out
}

function stripShellCommentLines(content: string): string {
  return content
    .split(/\r?\n/)
    .map((line) => (/^\s*#/.test(line) ? '' : line))
    .join('\n')
}

function extractAwsS3Commands(content: string): string[] {
  // Collapse backslash continuations so multi-line `aws s3 sync`/`rm` flags stay together.
  const joined = stripShellCommentLines(content).replace(/\\[ \t]*\r?\n[ \t]*/g, ' ')
  return joined.match(/\baws\s+s3\s+(?:sync|rm)\b[^\n;&|]*/g) ?? []
}

function scanWebBucketWriters(content: string): {
  protectedDeleteSyncs: string[]
  violations: string[]
} {
  const protectedDeleteSyncs: string[] = []
  const violations: string[] = []

  for (const cmd of extractAwsS3Commands(content)) {
    if (!WEB_BUCKET_TARGET.test(cmd)) continue
    const isSync = /\baws\s+s3\s+sync\b/.test(cmd)
    const isRm = /\baws\s+s3\s+rm\b/.test(cmd)
    if (isSync && HAS_DELETE_FLAG.test(cmd)) {
      if (HAS_BOLT_EXCLUDE.test(cmd)) protectedDeleteSyncs.push(cmd)
      else violations.push(cmd)
    } else if (isRm && !HAS_BOLT_EXCLUDE.test(cmd)) {
      violations.push(cmd)
    }
  }

  return { protectedDeleteSyncs, violations }
}

describe('CI/CD workflow, S3 bolt/* protection, Terraform, and docs invariants (QVR-243-AC6a, AC5c)', () => {
  it('protects /bolt/* in every workflow and scripts/cd file that syncs or deletes from the web bucket (Bob #2)', () => {
    const candidates = [
      ...listFilesRecursive(
        '.github/workflows',
        (name) => name.endsWith('.yml') || name.endsWith('.yaml'),
      ),
      ...listFilesRecursive('scripts/cd', () => true),
    ]

    const protectedSyncFiles = new Set<string>()
    const allViolations: string[] = []

    for (const rel of candidates) {
      const { protectedDeleteSyncs, violations } = scanWebBucketWriters(readRepoFile(rel))
      if (protectedDeleteSyncs.length > 0) protectedSyncFiles.add(rel)
      for (const cmd of violations) {
        allViolations.push(`${rel}: ${cmd}`)
      }
    }

    expect(allViolations, 'unprotected web-bucket s3 sync --delete or s3 rm found').toEqual([])
    expect(protectedSyncFiles.has('.github/workflows/deploy-test.yml')).toBe(true)
    expect(protectedSyncFiles.has('.github/workflows/release-prod.yml')).toBe(true)

    // Negative check: multi-line unprotected sync --delete and s3 rm are flagged
    const syntheticBadWorkflow = [
      '      - name: Unprotected third sync',
      '        run: |',
      '          aws s3 sync apps/web/dist/ "s3://${WEB_BUCKET}/" \\',
      '            --delete \\',
      '            --cache-control "public, max-age=300"',
      '          aws s3 rm "s3://${WEB_BUCKET}/" \\',
      '            --recursive',
    ].join('\n')
    const syntheticScan = scanWebBucketWriters(syntheticBadWorkflow)
    expect(syntheticScan.violations).toHaveLength(2)
    expect(syntheticScan.protectedDeleteSyncs).toHaveLength(0)
  })

  it('enforces Bolt publish ordering, BH243P-2 verify-before-key-fetch, Cache-Control, and verify-published.mjs', () => {
    for (const [workflowPath, secretId] of [
      ['.github/workflows/deploy-test.yml', 'quiver/test/sidecar-signing-key'],
      ['.github/workflows/release-prod.yml', 'quiver/prod/sidecar-signing-key'],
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
      // BH243C-2: updatesUrl comes from package-crx.mjs output, not hardcoded in workflow YAML
      expect(text).toContain('JSON.parse(process.argv[1]).updatesUrl')
      expect(text).toContain('--updates-url "${UPDATES_URL}"')
      expect(text).not.toMatch(/--updates-url\s+"https:\/\//)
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
    expect(readme).toContain('/auth/session')
    expect(readme).toContain('/api/suno/sidecar/clinic')
    expect(readme).toContain('/api/cdr/patients')
    expect(readme).toContain('/launch-lookup')
    expect(readme).toContain('ARROW_WEB_ORIGIN')

    const opsDoc = readRepoFile('docs/sidecar-security-and-operations.md')
    expect(opsDoc).toContain("the Suno user isn't checked yet")
    expect(opsDoc).toContain('Lost or Compromised Prod Signing Key Recovery')
    expect(opsDoc).toContain('noncurrent_days = 30')
    expect(opsDoc).toContain('prod` extension ONLY')
    expect(opsDoc).toContain('ExtensionInstallForcelist')
    expect(opsDoc).toContain('ExtensionInstallBlocklist')
    expect(opsDoc).toContain('Never describe `host_permissions` as a path limit')
    expect(opsDoc).toContain('/auth/session')
    expect(opsDoc).toContain('/api/suno/sidecar/clinic')
    expect(opsDoc).toContain('/api/cdr/patients')
    expect(opsDoc).toContain('/launch-lookup')
    expect(opsDoc).toContain('ARROW_WEB_ORIGIN')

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
