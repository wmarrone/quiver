/** One list for the assistant coverage include and the 90% branch gate. */
export const ASSISTANT_COVERAGE_FILES = [
  'apps/api/src/routes/assistantAuth.ts',
  'apps/api/src/routes/assistantGrant.ts',
  'apps/api/src/routes/assistantMcp.ts',
  'apps/api/src/routes/assistantOauthToken.ts',
  'apps/api/src/routes/assistantPages.ts',
  'apps/api/src/services/assistant/AssistantGrantService.ts',
  'apps/api/src/services/assistant/AssistantOAuthTransactionService.ts',
  'apps/api/src/services/assistant/assistantConnectors.ts',
  'apps/api/src/services/assistant/assistantCrypto.ts',
  'apps/api/src/services/assistant/assistantLimiter.ts',
  'apps/api/src/services/assistant/assistantRuntime.ts',
  'apps/api/src/services/assistant/assistantStore.ts',
  'apps/api/src/services/assistant/typeormAssistantStore.ts',
  'apps/api/src/middleware/assistantBearer.ts',
  'apps/api/src/services/cognito/CognitoAccessTokenVerifier.ts',
  'apps/api/src/services/cognito/cognitoJwks.ts',
  'apps/api/src/mcp/assistantBearerRoutes.ts',
  'apps/api/src/mcp/composeRequest.ts',
  'apps/api/src/mcp/composedGet.ts',
  'apps/api/src/mcp/definitionsCatalog.ts',
  'apps/api/src/mcp/getDefinitionTool.ts',
  'apps/api/src/mcp/getPracticeTool.ts',
  'apps/api/src/mcp/listDefinitionsTool.ts',
  'apps/api/src/mcp/listPracticesTool.ts',
  'apps/api/src/mcp/mcpRateCharge.ts',
  'apps/api/src/mcp/mcpToolContract.ts',
  'apps/api/src/mcp/tools.ts',
] as const

export function assistantUnitCoverageInclude(): string[] {
  return ASSISTANT_COVERAGE_FILES.map((file) => file.slice('apps/api/'.length))
}
