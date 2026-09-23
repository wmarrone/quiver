import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')
const apiSrc = path.join(__dirname, 'src')

export default defineConfig({
  root: repoRoot,
  resolve: {
    alias: {
      '@api-src': apiSrc,
    },
  },
  test: {
    root: repoRoot,
    environment: 'node',
    globalSetup: [path.join(repoRoot, 'tests/integration/globalSetup.ts')],
    setupFiles: [path.join(repoRoot, 'tests/integration/setup.ts')],
    include: ['tests/integration/**/*.test.ts'],
    testTimeout: 120_000,
    server: {
      deps: {
        /** Resolve transitive `@aws-sdk/*` and other CJS deps from `apps/api` when tests live at repo root. */
        inline: [/@aws-sdk\//, 'supertest', 'superagent'],
      },
    },
  },
})
