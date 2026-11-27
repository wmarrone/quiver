import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const root = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  root,
  test: {
    environment: 'node',
    include: ['__tests__/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: [
        'methodStamp.ts',
        'historyWindow.ts',
        'roundHalfEven.ts',
        'coverageEnv.ts',
        'trendCsv.ts',
        'trendReport.ts',
        'weeklySnapshot.ts',
        'jobSummary.ts',
      ],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
})
