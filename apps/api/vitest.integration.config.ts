import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { ASSISTANT_COVERAGE_FILES } from './src/mcp/assistantCoverageFiles'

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
    include:
      process.env.ASSISTANT_COVERAGE === '1'
        ? [
            'tests/integration/**/*.test.ts',
            'apps/api/src/services/assistant/__tests__/**/*.test.ts',
            'apps/api/src/routes/__tests__/assistantRoutes.test.ts',
            'apps/api/src/routes/__tests__/assistantConnectConsentToken.test.ts',
            'apps/api/src/middleware/__tests__/assistantBearer.test.ts',
            'apps/api/src/mcp/__tests__/getPracticeTool.test.ts',
            'apps/api/src/mcp/__tests__/listPracticesTool.test.ts',
            'apps/api/src/mcp/__tests__/mcpRateCharge.test.ts',
            'apps/api/src/services/cognito/__tests__/CognitoAccessTokenVerifier.test.ts',
          ]
        : ['tests/integration/**/*.test.ts'],
    testTimeout: 120_000,
    ...(process.env.ASSISTANT_COVERAGE === '1'
      ? {
          coverage: {
            enabled: true,
            provider: 'v8' as const,
            reporter: ['json'],
            reportsDirectory: process.env.ASSISTANT_COVERAGE_DIR ?? 'apps/api/coverage/integration',
            include: [...ASSISTANT_COVERAGE_FILES],
          },
        }
      : {}),
    server: {
      deps: {
        /** Resolve transitive `@aws-sdk/*` and other CJS deps from `apps/api` when tests live at repo root. */
        inline: [/@aws-sdk\//, 'supertest', 'superagent'],
      },
    },
  },
})
