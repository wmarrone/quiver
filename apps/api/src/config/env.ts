/**
 * Injected at container startup (ECS + Secrets Manager) — never hardcode in image.
 * @see Plan 01 §2.3, §5.1
 */
export function getAwsRegion(): string {
  return process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? "us-east-2";
}

export function getCognitoUserPoolId(): string {
  const id = process.env.COGNITO_USER_POOL_ID;
  if (id == null || id.length === 0) {
    throw new Error("COGNITO_USER_POOL_ID is required for Cognito and JWT verification");
  }
  return id;
}

export function getCognitoAppClientId(): string {
  const id = process.env.COGNITO_APP_CLIENT_ID;
  if (id == null || id.length === 0) {
    throw new Error("COGNITO_APP_CLIENT_ID is required for JWT verification");
  }
  return id;
}

/** Deployment stage, e.g. `prod` / `staging` — used in Secrets Manager secret name prefixes. */
export function getEnvName(): string {
  const n = process.env.QUIVER_ENV ?? process.env.ENV_NAME;
  if (n == null || n.length === 0) {
    return "dev";
  }
  return n;
}
