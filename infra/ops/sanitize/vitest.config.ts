import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'ci/**/*.test.ts'],
    exclude: ['src/**/*.integration.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json'],
      include: ['src/**/*.ts', 'ci/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/*.integration.test.ts',
        'src/testSetup/**',
        'src/pin/generateImageSchema.ts',
        'ci/**/*.test.ts',
        'ci/**/*Cli.ts',
      ],
      thresholds: {
        perFile: true,
        lines: 90,
        branches: 90,
      },
    },
  },
})
