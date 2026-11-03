import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['src/**/*.integration.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json'],
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/*.integration.test.ts',
        'src/testSetup/**',
        'src/pin/generateImageSchema.ts',
      ],
      thresholds: {
        perFile: true,
        lines: 90,
        branches: 90,
      },
    },
  },
})
