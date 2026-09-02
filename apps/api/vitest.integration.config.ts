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
