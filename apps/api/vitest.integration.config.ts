import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')
const apiSrc = path.join(__dirname, 'src')
/**
 * Integration `root` is the repo (master). `@aws-sdk/client-kms` and
 * `@aws-sdk/client-s3` are `@quiver/api` deps and are not hoisted, so Vite
 * cannot load `createIntegrationApp` / `createApp` from `tests/integration/**`.
 * Unit vitest keeps master’s `apps/api` root and does not need this map.
 * Do not add `moduleDirectories`.
 */
const apiRequire = createRequire(path.join(__dirname, 'package.json'))
const awsSdkAliases = Object.fromEntries(
  (
    [
      '@aws-sdk/client-cognito-identity-provider',
      '@aws-sdk/client-kms',
      '@aws-sdk/client-s3',
      '@aws-sdk/client-secrets-manager',
      '@aws-sdk/client-ses',
      '@aws-sdk/s3-request-presigner',
    ] as const
  ).map((name) => [name, apiRequire.resolve(name)]),
)

export default defineConfig({
  root: repoRoot,
  resolve: {
    alias: {
      '@api-src': apiSrc,
      ...awsSdkAliases,
    },
  },
  test: {
    root: repoRoot,
    environment: 'node',
    setupFiles: [path.join(repoRoot, 'tests/integration/setup.ts')],
    include: ['tests/integration/**/*.test.ts', 'apps/api/src/__tests__/acquisition/**/*.test.ts'],
    testTimeout: 120_000,
    server: {
      deps: {
        /** Master's inline list. Do not add `moduleDirectories`. */
        inline: [/@aws-sdk\//, 'supertest', 'superagent'],
      },
    },
  },
})
