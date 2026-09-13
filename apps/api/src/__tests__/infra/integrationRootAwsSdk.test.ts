/**
 * Integration vitest root is the repo root, so `@aws-sdk/*` imports in
 * `tests/integration/helpers/createIntegrationApp.ts` resolve from root
 * node_modules, not apps/api. Cognito and Secrets Manager were already listed;
 * KMS was not, and CI failed with Cannot find package '@aws-sdk/client-kms'.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../../')

describe('integration helper AWS SDK deps at repo root', () => {
  it('root package.json lists every @aws-sdk client createIntegrationApp imports', () => {
    const helper = readFileSync(
      path.join(repoRoot, 'tests/integration/helpers/createIntegrationApp.ts'),
      'utf8',
    )
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      devDependencies: Record<string, string>
    }
    const imported = [...helper.matchAll(/from '@aws-sdk\/([^']+)'/g)].map((m) => `@aws-sdk/${m[1]}`)
    expect(imported.length).toBeGreaterThan(0)
    for (const name of imported) {
      expect(pkg.devDependencies[name], name).toBeTruthy()
    }
  })
})
