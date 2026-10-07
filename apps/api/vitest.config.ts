import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const dirname = path.dirname(fileURLToPath(import.meta.url))

const assistantSources = [
  'src/routes/assistantAuth.ts',
  'src/routes/assistantGrant.ts',
  'src/routes/assistantMcp.ts',
  'src/routes/assistantOauthToken.ts',
  'src/routes/assistantPages.ts',
  'src/services/assistant/AssistantGrantService.ts',
  'src/services/assistant/AssistantOAuthTransactionService.ts',
  'src/services/assistant/assistantCrypto.ts',
  'src/services/assistant/assistantLimiter.ts',
  'src/services/assistant/assistantRuntime.ts',
  'src/services/assistant/assistantStore.ts',
  'src/services/assistant/typeormAssistantStore.ts',
  'src/middleware/assistantBearer.ts',
  'src/services/cognito/CognitoAccessTokenVerifier.ts',
  'src/services/cognito/cognitoJwks.ts',
  'src/mcp/composeRequest.ts',
  'src/mcp/getPracticeTool.ts',
  'src/mcp/assistantBearerRoutes.ts',
]

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    setupFiles: [path.join(dirname, 'src/__tests__/support/vitestSetup.ts')],
    testTimeout: 30_000,
    ...(process.env.ASSISTANT_COVERAGE === '1'
      ? {
          coverage: {
            enabled: true,
            provider: 'v8' as const,
            reporter: ['json'],
            reportsDirectory: process.env.ASSISTANT_COVERAGE_DIR ?? 'coverage/unit',
            include: assistantSources,
          },
        }
      : {}),
  },
})
