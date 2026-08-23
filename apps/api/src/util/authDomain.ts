/**
 * Strips secret-bearing keys from `provider_config` before it reaches an API
 * response. `client_secret` is never persisted; `oidc_client_secret_secret_arn`
 * is a leftover from the Secrets Manager era and is removed by
 * `DropOrgScopedSecretArns1745645100074`. Both are filtered here because this is
 * an allow-by-default bag of operator-supplied keys (ADR-0005 rule 4).
 */
export function sanitizeProviderConfigForResponse(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const {
    client_secret: _clientSecret,
    oidc_client_secret_secret_arn: _legacyArn,
    ...rest
  } = input
  return { ...rest }
}
