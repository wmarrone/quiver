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
    include:
      process.env.ASSISTANT_COVERAGE === '1'
        ? [
            'tests/integration/**/*.test.ts',
            'apps/api/src/services/assistant/__tests__/**/*.test.ts',
            'apps/api/src/routes/__tests__/assistantRoutes.test.ts',
            'apps/api/src/routes/__tests__/assistantHttpCoverage.test.ts',
            'apps/api/src/middleware/__tests__/assistantBearer.test.ts',
            'apps/api/src/mcp/__tests__/getPracticeTool.test.ts',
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
            include: [
              'apps/api/src/routes/assistantAuth.ts',
              'apps/api/src/routes/assistantGrant.ts',
              'apps/api/src/routes/assistantMcp.ts',
              'apps/api/src/routes/assistantOauthToken.ts',
              'apps/api/src/routes/assistantPages.ts',
              'apps/api/src/services/assistant/AssistantGrantService.ts',
              'apps/api/src/services/assistant/AssistantOAuthTransactionService.ts',
              'apps/api/src/services/assistant/assistantCrypto.ts',
              'apps/api/src/services/assistant/assistantLimiter.ts',
              'apps/api/src/services/assistant/assistantRuntime.ts',
              'apps/api/src/services/assistant/assistantStore.ts',
              'apps/api/src/services/assistant/typeormAssistantStore.ts',
              'apps/api/src/middleware/assistantBearer.ts',
              'apps/api/src/services/cognito/CognitoAccessTokenVerifier.ts',
              'apps/api/src/services/cognito/cognitoJwks.ts',
              'apps/api/src/mcp/composeRequest.ts',
              'apps/api/src/mcp/getPracticeTool.ts',
              'apps/api/src/mcp/assistantBearerRoutes.ts',
            ],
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
