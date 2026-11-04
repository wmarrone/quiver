import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.integration.test.ts', 'src/**/*.test.ts'],
    fileParallelism: false,
    setupFiles: ['src/testSetup/localOnly.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
})
