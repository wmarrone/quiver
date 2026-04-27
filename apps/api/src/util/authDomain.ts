/**
 * Strips non-persisted sensitive keys for API JSON (DB still stores ARN references).
 */
export function sanitizeProviderConfigForResponse(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const { client_secret: _a, ...rest } = input
  return { ...rest }
}
