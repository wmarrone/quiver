import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')
const apiSrc = path.join(__dirname, 'src')
const apiRequire = createRequire(path.join(__dirname, 'package.json'))

export default defineConfig({
  root: repoRoot,
  resolve: {
    alias: {
      '@api-src': apiSrc,
      /** `client-kms` is an api dep; vitest root is the repo, so it is not hoisted. */
      '@aws-sdk/client-kms': apiRequire.resolve('@aws-sdk/client-kms'),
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
        /** Resolve `@aws-sdk/*` (including `client-kms`, an api dep not hoisted to root) from `apps/api`. */
        inline: [/@aws-sdk\//, 'supertest', 'superagent'],
        moduleDirectories: ['node_modules', path.join(__dirname, 'node_modules')],
      },
    },
  },
})
