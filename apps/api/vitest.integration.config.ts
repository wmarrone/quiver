import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { noahEsCertCoverageInclude } from './vitest.config'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')
const apiSrc = path.join(__dirname, 'src')

export default defineConfig({
  root: repoRoot,
  resolve: {
    alias: {
      '@api-src': apiSrc,
      '@vitest/coverage-v8': path.join(__dirname, 'node_modules/@vitest/coverage-v8'),
    },
  },
  test: {
    root: repoRoot,
    environment: 'node',
    globalSetup: [path.join(repoRoot, 'tests/integration/globalSetup.ts')],
    setupFiles: [path.join(repoRoot, 'tests/integration/setup.ts')],
    include: [
      'tests/integration/**/*.test.ts',
      'apps/api/src/services/noahEs/__tests__/noahEsCertFollowup.unit.test.ts',
      'apps/api/src/controllers/__tests__/cdrNoahDeletedController.test.ts',
    ],
    testTimeout: 120_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary'],
      include: noahEsCertCoverageInclude.map((file) => path.join('apps/api', file)),
      thresholds: {
        branches: 90,
        perFile: true,
      },
    },
    server: {
      deps: {
        /** Resolve transitive `@aws-sdk/*` and other CJS deps from `apps/api` when tests live at repo root. */
        inline: [/@aws-sdk\//, 'supertest', 'superagent'],
      },
    },
  },
})
