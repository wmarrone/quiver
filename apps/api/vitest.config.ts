import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts', 'src/http/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/http/contentDisposition.ts'],
      thresholds: {
        perFile: true,
        statements: 90,
        branches: 90,
        functions: 90,
        lines: 90,
      },
    },
    setupFiles: [path.join(dirname, 'src/__tests__/support/vitestSetup.ts')],
    testTimeout: 30_000,
  },
})
