/**
 * Required env for integration tests that exercise `/auth/*` and Cognito-shaped JWTs.
 */
export function applyIntegrationAuthEnv(): void {
  process.env.NODE_ENV = 'test'
  process.env.AWS_REGION = 'us-east-2'
  process.env.COGNITO_OAUTH_BASE_URL = 'https://pool.auth.us-east-2.amazoncognito.com'
  process.env.COGNITO_USER_POOL_ID = 'us-east-2_xxxx'
  process.env.COGNITO_APP_CLIENT_ID = 'testclientid'
  process.env.API_PUBLIC_BASE_URL = 'http://127.0.0.1:37541'
  process.env.SPA_BASE_URL = 'https://app.example.com'
  process.env.AUTH_REDIRECT_HOST_ALLOWLIST =
    'app.example.com,localhost,localhost:3000,localhost:3001,127.0.0.1'
  process.env.SESSION_SECRET = '0'.repeat(32)
  process.env.QUIVER_ENV = 'dev'
}
